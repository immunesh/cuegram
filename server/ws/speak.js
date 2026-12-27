import { resolveVoice, synthesizePiece, splitSentences, TTS_SAMPLE_RATE } from '../engines/tts.js';
import { ttsCost } from '../catalog.js';
import { logRequest, uuid } from '../auth.js';
import { parseOutputRate } from '../engines/audio.js';
import { sendJson, sendError, encodeRaw, RAW_OUTPUT } from './common.js';

/** Streaming text-to-speech over WebSocket: /v1/speak */
export function handleSpeakStream(ws, req, key, query, release) {
  const requestId = uuid();
  const started = Date.now();
  let voice;
  try {
    voice = resolveVoice(query.model);
  } catch (e) {
    sendError(ws, e.message, 'BadRequest');
    ws.close(1008, 'invalid model');
    release();
    return;
  }
  const encoding = String(query.encoding || 'linear16');
  if (!RAW_OUTPUT.includes(encoding)) {
    sendError(ws, `WebSocket TTS supports encoding ${RAW_OUTPUT.join(', ')}.`, 'BadRequest');
    ws.close(1008, 'invalid encoding');
    release();
    return;
  }
  let out;
  try {
    out = { encoding, sample_rate: parseOutputRate(query.sample_rate) };
  } catch (e) {
    sendError(ws, e.message, 'BadRequest', 'INVALID_QUERY_PARAMETER');
    ws.close(1008, 'invalid sample_rate');
    release();
    return;
  }
  let speed = Number(query.speed || 1);
  let buffer = '';
  let characters = 0;
  let audioSeconds = 0;
  let generation = 0; // bumps on Clear so in-flight synthesis is discarded
  let chain = Promise.resolve();
  let flushes = 0;

  sendJson(ws, { type: 'Metadata', request_id: requestId, model_name: voice.id, model_version: '2026-10-01', model_uuid: voice.id });

  function flush() {
    const text = buffer.trim();
    buffer = '';
    const gen = generation;
    const seq = flushes++;
    chain = chain.then(async () => {
      for (const piece of splitSentences(text)) {
        if (gen !== generation || ws.readyState !== 1) return;
        const audio = await synthesizePiece(piece, { model: voice.id, speed });
        if (gen !== generation || ws.readyState !== 1) return;
        audioSeconds += audio.length / TTS_SAMPLE_RATE;
        ws.send(encodeRaw(audio, TTS_SAMPLE_RATE, out));
      }
      if (gen === generation) sendJson(ws, { type: 'Flushed', sequence_id: seq });
    }).catch((e) => sendError(ws, `Synthesis failed: ${e.message}`));
    return chain;
  }

  ws.on('message', async (data, isBinary) => {
    if (isBinary) return;
    let msg;
    try { msg = JSON.parse(data.toString()); } catch { return sendError(ws, 'Messages must be JSON.', 'BadRequest'); }
    switch (msg.type) {
      case 'Speak': {
        const text = String(msg.text || '');
        if (characters + text.length > 100000) return sendError(ws, 'Character limit for this connection reached.', 'BadRequest');
        characters += text.length;
        buffer += text;
        // Auto-flush very long buffers so a client that never flushes still hears audio.
        if (buffer.length > 2000) flush();
        break;
      }
      case 'Flush': flush(); break;
      case 'Clear':
        generation++;
        buffer = '';
        sendJson(ws, { type: 'Cleared', sequence_id: flushes });
        break;
      case 'Close':
        if (buffer.trim()) await flush();
        else await chain;
        ws.close(1000);
        break;
      default:
        sendJson(ws, { type: 'Warning', description: `Unknown message type "${msg.type}".`, code: 'UNKNOWN_MESSAGE_TYPE' });
    }
  });

  let done = false;
  ws.on('close', () => {
    if (done) return;
    done = true;
    generation++;
    logRequest({
      id: requestId, projectId: key.project_id, apiKeyId: key.id, keyComment: key.comment, source: key.ephemeral ? 'playground' : 'api',
      endpoint: 'speak', method: 'WS', path: '/v1/speak', model: voice.id, status: 101, characters, durationSec: audioSeconds,
      cost: ttsCost({ characters, plan: key.plan }), features: { streaming: true, encoding }, responseMs: Date.now() - started,
    });
    release();
  });
}
