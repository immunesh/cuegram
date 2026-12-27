import { parseListenOptions, modelInfo, enabledFeatures, billableFeatures } from '../listen.js';
import { transcribe } from '../engines/stt.js';
import { toWords, applyFeatures, joinWords } from '../engines/postprocess.js';
import { createStreamDecoder, createPcmResampler, SAMPLE_RATE } from '../engines/audio.js';
import { Vad } from '../engines/vad.js';
import { sttCost } from '../catalog.js';
import { logRequest, uuid } from '../auth.js';
import { sendJson, sendError } from './common.js';

const RAW = ['linear16', 'linear32', 'pcm_f32le'];
const MAX_SEGMENT_SEC = 12;
const INTERIM_EVERY_SEC = 0.9;
const IDLE_TIMEOUT_MS = 12000;

/** Live transcription over WebSocket: /v1/listen */
export function handleListenStream(ws, req, key, query, release) {
  const requestId = uuid();
  const started = Date.now();
  let o;
  try {
    o = parseListenOptions(query);
  } catch (e) {
    sendError(ws, e.message, 'BadRequest', 'INVALID_QUERY_PARAMETER');
    ws.close(1008, e.message.slice(0, 120));
    release();
    return;
  }
  const { uuid: modelUuid, info } = modelInfo(o.model);
  const endpointing = o.endpointing === false ? null : Math.max(100, o.endpointing ?? 500);
  const vad = new Vad({ endpointingMs: endpointing ?? 60000 });

  let total = 0; // samples received
  let seg = []; // Float32Array chunks of the current segment
  let segLen = 0;
  let segStart = 0; // seconds
  let hasSpeech = false;
  let lastInterimAt = 0;
  let interimBusy = false;
  let chain = Promise.resolve();
  let lastWordEnd = 0;
  let closed = false;
  let idleTimer;

  const segAudio = () => {
    const out = new Float32Array(segLen);
    let off = 0;
    for (const c of seg) { out.set(c, off); off += c.length; }
    return out;
  };

  const resultMessage = (alt, { isFinal, speechFinal, start, duration, fromFinalize = false }) => ({
    type: 'Results', channel_index: [0, 1], duration: round(duration), start: round(start), is_final: isFinal, speech_final: speechFinal,
    channel: { alternatives: [alt] },
    metadata: { request_id: requestId, model_info: info, model_uuid: modelUuid },
    from_finalize: fromFinalize,
  });

  async function recognise(audio, offset) {
    const { words } = await transcribe(audio, { model: o.model, language: o.language, offset });
    const alt = applyFeatures(toWords(words), { ...o, paragraphs: false, diarize: false });
    const { search, ...rest } = alt;
    return { ...rest, ...(search ? { search } : {}) };
  }

  function finalize({ speechFinal, fromFinalize = false }) {
    const audio = segAudio();
    const start = segStart;
    const duration = audio.length / SAMPLE_RATE;
    const spoke = hasSpeech;
    seg = [];
    segLen = 0;
    segStart = total / SAMPLE_RATE;
    hasSpeech = false;
    lastInterimAt = 0;
    chain = chain.then(async () => {
      if (closed && ws.readyState !== 1) return;
      const alt = spoke && duration > 0.15 ? await recognise(audio, start) : { transcript: '', confidence: 0, words: [] };
      if (alt.words.length) lastWordEnd = alt.words[alt.words.length - 1].end;
      sendJson(ws, resultMessage(alt, { isFinal: true, speechFinal, start, duration, fromFinalize }));
      if (speechFinal && o.utterance_end_ms && alt.words.length) {
        sendJson(ws, { type: 'UtteranceEnd', channel: [0, 1], last_word_end: lastWordEnd });
      }
    }).catch((e) => sendError(ws, `Transcription failed: ${e.message}`));
    return chain;
  }

  function interim() {
    if (!o.interim_results || interimBusy || !hasSpeech) return;
    const audio = segAudio();
    const start = segStart;
    interimBusy = true;
    recognise(audio, start)
      .then((alt) => {
        // Drop interim results that arrive after their segment was finalized.
        if (start === segStart && alt.transcript) sendJson(ws, resultMessage(alt, { isFinal: false, speechFinal: false, start, duration: audio.length / SAMPLE_RATE }));
      })
      .catch(() => {})
      .finally(() => { interimBusy = false; });
  }

  function onPcm(pcm) {
    if (closed) return;
    seg.push(pcm);
    segLen += pcm.length;
    total += pcm.length;
    for (const ev of vad.push(pcm)) {
      if (ev.type === 'start') {
        hasSpeech = true;
        if (o.vad_events) sendJson(ws, { type: 'SpeechStarted', channel: [0], timestamp: round(ev.time) });
      } else if (ev.type === 'end' && endpointing !== null) {
        finalize({ speechFinal: true });
      }
    }
    const segSec = segLen / SAMPLE_RATE;
    if (!hasSpeech && segSec > 2) {
      // Trim leading silence but keep 300ms of pre-roll for the next word.
      const keep = Math.round(0.3 * SAMPLE_RATE);
      const audio = segAudio().slice(-keep);
      seg = [audio];
      segLen = audio.length;
      segStart = (total - keep) / SAMPLE_RATE;
    } else if (segSec > MAX_SEGMENT_SEC) {
      finalize({ speechFinal: false });
    } else if (hasSpeech && segSec - lastInterimAt >= INTERIM_EVERY_SEC) {
      lastInterimAt = segSec;
      interim();
    }
  }

  const encoding = o.encoding;
  let decoder = null;
  let resampler = null;
  if (encoding && RAW.includes(encoding) && !o.sample_rate) {
    sendError(ws, 'sample_rate is required with raw encodings.', 'BadRequest', 'INVALID_QUERY_PARAMETER');
    ws.close(1008, 'sample_rate required');
    release();
    return;
  }
  if (encoding && RAW.includes(encoding) && (o.channels || 1) === 1) {
    resampler = createPcmResampler(o.sample_rate, encoding);
  } else {
    // Containerized audio and multi-channel raw PCM go through ffmpeg (downmixed to mono).
    decoder = createStreamDecoder({ encoding, sample_rate: o.sample_rate, channels: o.channels }, onPcm);
  }

  const resetIdle = () => {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      sendError(ws, 'No audio or KeepAlive received for 12 seconds; closing the stream.', 'Timeout', 'NET-0001');
      shutdown(1011);
    }, IDLE_TIMEOUT_MS);
  };
  resetIdle();

  ws.on('message', (data, isBinary) => {
    resetIdle();
    if (isBinary) {
      if (resampler) onPcm(resampler(data));
      else decoder.write(data);
      return;
    }
    let msg;
    try { msg = JSON.parse(data.toString()); } catch { return; }
    if (msg.type === 'Finalize') finalize({ speechFinal: false, fromFinalize: true });
    else if (msg.type === 'CloseStream') shutdown(1000);
  });
  ws.on('close', () => shutdown(null));
  ws.on('error', () => shutdown(null));

  let shutting = false;
  async function shutdown(code) {
    if (shutting) return;
    shutting = true;
    clearTimeout(idleTimer);
    if (decoder) await decoder.end();
    if (segLen && ws.readyState === 1) await finalize({ speechFinal: true });
    await chain;
    closed = true;
    const duration = total / SAMPLE_RATE;
    if (ws.readyState === 1) {
      sendJson(ws, { type: 'Metadata', transaction_key: 'deprecated', request_id: requestId, sha256: '', created: new Date(started).toISOString(), duration: round(duration), channels: 1, models: [modelUuid], model_info: { [modelUuid]: info } });
      if (code) ws.close(code);
    }
    logRequest({
      id: requestId, projectId: key.project_id, apiKeyId: key.id, keyComment: key.comment, source: key.ephemeral ? 'playground' : 'api',
      endpoint: 'listen-stream', method: 'WS', path: '/v1/listen', model: o.model, status: 101, durationSec: duration,
      cost: sttCost({ model: o.model, minutes: duration / 60, streaming: true, features: billableFeatures(o), plan: key.plan }),
      features: { ...enabledFeatures(o), streaming: true }, responseMs: Date.now() - started,
    });
    release();
  }
}

const round = (n) => Math.round(n * 1000) / 1000;
export { joinWords };
