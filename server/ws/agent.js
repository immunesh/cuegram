import { transcribe } from '../engines/stt.js';
import { synthesizePiece, resolveVoice, TTS_SAMPLE_RATE } from '../engines/tts.js';
import { streamChat, resolveProvider } from '../engines/llm.js';
import { createPcmResampler, createStreamDecoder, parseSampleRate, parseOutputRate, SAMPLE_RATE } from '../engines/audio.js';
import { applyFeatures, toWords } from '../engines/postprocess.js';
import { Vad } from '../engines/vad.js';
import { agentCost, STT_MODELS, DEFAULT_TTS } from '../catalog.js';
import { logRequest, uuid } from '../auth.js';
import { safeFetch, parsePublicUrl } from '../safe-fetch.js';
import { sendJson, sendError, encodeRaw, RAW_OUTPUT, speakable } from './common.js';

const MAX_TOOL_ROUNDS = 5;
const FUNCTION_TIMEOUT_MS = 30000;
const PREROLL_SEC = 0.3;

/**
 * Voice agent over WebSocket: /v1/agent/converse
 * Client → server: Settings, binary audio, UpdatePrompt, UpdateSpeak, InjectAgentMessage,
 *                  InjectUserMessage, FunctionCallResponse, KeepAlive
 * Server → client: Welcome, SettingsApplied, UserStartedSpeaking, ConversationText,
 *                  AgentThinking, FunctionCallRequest, AgentStartedSpeaking, binary audio,
 *                  AgentAudioDone, Warning, Error
 */
export function handleAgent(ws, req, key, _query, release) {
  const requestId = uuid();
  const connectedAt = Date.now();
  let settings = null;
  let appliedAt = null;
  let history = [];
  let prompt = '';
  let voice = DEFAULT_TTS;
  let listenModel = 'cue-lite';
  let keyterms = [];
  let think = {};
  let output = { encoding: 'linear16', sample_rate: 24000 };
  let feed = null; // (Buffer) => void, set after Settings
  let decoder = null;
  let vad = null;
  let userAudio = [];
  let userLen = 0;
  let preroll = [];
  let turn = null; // { controller, id }
  let agentSpeaking = false;
  let pendingFunctions = new Map(); // id -> resolve
  let busy = Promise.resolve();
  let closed = false;
  let llmTokens = { input: 0, output: 0 };

  sendJson(ws, { type: 'Welcome', request_id: requestId });

  function applySettings(msg) {
    const a = msg.agent || {};
    const input = msg.audio?.input || { encoding: 'linear16', sample_rate: 16000 };
    const out = msg.audio?.output || {};
    output = { encoding: out.encoding || 'linear16', sample_rate: parseOutputRate(out.sample_rate, 'audio.output.sample_rate') || 24000 };
    if (!RAW_OUTPUT.includes(output.encoding)) throw new Error(`audio.output.encoding must be one of ${RAW_OUTPUT.join(', ')}`);
    const rate = parseSampleRate(input.sample_rate, { name: 'audio.input.sample_rate' }) || 16000;
    for (const e of [a.think?.endpoint, ...(a.think?.functions || []).map((f) => f?.endpoint)]) if (e?.url) parsePublicUrl(e.url);
    listenModel = a.listen?.provider?.model && STT_MODELS[a.listen.provider.model] ? a.listen.provider.model : 'cue-lite';
    keyterms = a.listen?.provider?.keyterms || [];
    voice = resolveVoice(a.speak?.provider?.model || DEFAULT_TTS).id;
    think = {
      provider: a.think?.endpoint?.url ? 'open_ai' : resolveProvider(a.think?.provider?.type),
      model: a.think?.provider?.model,
      temperature: a.think?.provider?.temperature,
      endpoint: a.think?.endpoint,
      functions: (a.think?.functions || []).filter((f) => f?.name),
    };
    prompt = a.think?.prompt || 'You are a helpful voice assistant.';
    if (Array.isArray(a.context?.messages)) {
      history = a.context.messages
        .filter((m) => m.role === 'user' || m.role === 'assistant')
        .map((m) => ({ role: m.role, content: String(m.content || '') }));
    }

    if (['linear16', 'linear32'].includes(input.encoding || 'linear16')) {
      const resampler = createPcmResampler(rate, input.encoding || 'linear16');
      feed = (buf) => onPcm(resampler(buf));
    } else {
      decoder = createStreamDecoder({ encoding: input.encoding, sample_rate: rate }, onPcm);
      feed = (buf) => decoder.write(buf);
    }
    vad = new Vad({ endpointingMs: 700, minSpeechMs: 200 });
    settings = msg;
    appliedAt = Date.now();
  }

  const systemPrompt = () =>
    `${prompt}\n\nYou are speaking out loud in a real-time voice conversation. Reply in short, natural spoken sentences (usually one to three). Do not use markdown, lists, emoji or code formatting.`;

  // ------------------------------------------------------------ listening
  function onPcm(pcm) {
    if (closed || !vad) return;
    vad.gate = agentSpeaking ? 2.5 : 1; // resist echo of our own voice
    if (vad.speaking) {
      userAudio.push(pcm);
      userLen += pcm.length;
    } else {
      preroll.push(pcm);
      let n = preroll.reduce((s, c) => s + c.length, 0);
      while (preroll.length > 1 && n - preroll[0].length > PREROLL_SEC * SAMPLE_RATE) n -= preroll.shift().length;
    }
    for (const ev of vad.push(pcm)) {
      if (ev.type === 'start') {
        userAudio = [...preroll];
        userLen = userAudio.reduce((s, c) => s + c.length, 0);
        preroll = [];
        if (turn) interrupt();
        sendJson(ws, { type: 'UserStartedSpeaking' });
      } else if (ev.type === 'end') {
        const audio = concat(userAudio, userLen);
        userAudio = [];
        userLen = 0;
        busy = busy.then(() => handleUtterance(audio)).catch((e) => sendError(ws, e.message));
      }
    }
  }

  async function handleUtterance(audio) {
    if (audio.length < SAMPLE_RATE * 0.3) return;
    const { words } = await transcribe(audio, { model: listenModel, language: settings?.agent?.language || 'en' });
    const text = applyFeatures(toWords(words), { punctuate: true, keyterm: keyterms }).transcript.trim();
    if (!text || /^[.?!,\s]*$/.test(text)) return;
    history.push({ role: 'user', content: text });
    sendJson(ws, { type: 'ConversationText', role: 'user', content: text });
    runTurn({ userDoneAt: Date.now() });
  }

  function interrupt() {
    if (!turn) return;
    turn.controller.abort();
    turn = null;
    agentSpeaking = false;
    for (const resolve of pendingFunctions.values()) resolve(null);
    pendingFunctions.clear();
  }

  // ------------------------------------------------------------ speaking
  /** Speak queued sentences in order; returns helpers bound to this turn. */
  function makeSpeaker(t, timing) {
    let queue = Promise.resolve();
    let spoken = '';
    let first = true;
    const say = (sentence) => {
      const clean = speakable(sentence);
      if (!clean) return;
      queue = queue.then(async () => {
        if (t.controller.signal.aborted) return;
        const ttsStart = Date.now();
        const audio = await synthesizePiece(clean, { model: voice });
        if (t.controller.signal.aborted || ws.readyState !== 1) return;
        if (first) {
          first = false;
          agentSpeaking = true;
          const total = (Date.now() - (timing.userDoneAt || timing.startedAt)) / 1000;
          sendJson(ws, { type: 'AgentStartedSpeaking', total_latency: total, tts_latency: (Date.now() - ttsStart) / 1000, ttt_latency: timing.firstTokenAt ? (timing.firstTokenAt - timing.startedAt) / 1000 : 0 });
        }
        ws.send(encodeRaw(audio, TTS_SAMPLE_RATE, output));
        spoken += (spoken ? ' ' : '') + clean;
      });
    };
    const done = () => queue.then(() => {
      if (!t.controller.signal.aborted && !first) sendJson(ws, { type: 'AgentAudioDone' });
      if (turn === t) { agentSpeaking = false; }
      return spoken;
    });
    return { say, done };
  }

  /** Speak text directly (greeting, InjectAgentMessage). */
  async function speakText(text) {
    if (turn) interrupt();
    const t = { controller: new AbortController(), id: uuid() };
    turn = t;
    sendJson(ws, { type: 'ConversationText', role: 'assistant', content: text });
    const speaker = makeSpeaker(t, { startedAt: Date.now() });
    for (const s of sentences(text)) speaker.say(s);
    await speaker.done();
    if (turn === t) turn = null;
  }

  async function runTurn(timing) {
    if (turn) interrupt();
    const t = { controller: new AbortController(), id: uuid() };
    turn = t;
    timing.startedAt = Date.now();
    const signal = t.controller.signal;
    const speaker = makeSpeaker(t, timing);
    try {
      for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
        sendJson(ws, { type: 'AgentThinking', content: '' });
        let pending = '';
        let final = null;
        for await (const ev of streamChat({
          provider: think.provider, model: think.model, temperature: think.temperature, endpoint: think.endpoint,
          system: systemPrompt(), messages: history, tools: think.functions, signal, maxTokens: 1024,
        })) {
          if (signal.aborted) return;
          if (ev.type === 'text') {
            timing.firstTokenAt ||= Date.now();
            pending += ev.text;
            // Hand complete sentences to TTS as soon as they appear.
            let m;
            while ((m = pending.match(/^([\s\S]*?[.!?])(\s+|$)/)) && m[1].length > 1 && (m[2] || pending.length > m[1].length)) {
              speaker.say(m[1]);
              pending = pending.slice(m[0].length);
            }
            if (pending.length > 220) {
              const cut = pending.lastIndexOf(',');
              if (cut > 60) { speaker.say(pending.slice(0, cut + 1)); pending = pending.slice(cut + 1); }
            }
          } else if (ev.type === 'done') {
            final = ev;
          }
        }
        if (pending.trim()) speaker.say(pending);
        if (!final || signal.aborted) return;
        llmTokens.input += final.usage.input || 0;
        llmTokens.output += final.usage.output || 0;
        history.push(final.message);
        if (final.message.content) sendJson(ws, { type: 'ConversationText', role: 'assistant', content: final.message.content });
        const calls = final.message.toolCalls || [];
        if (!calls.length) break;
        const results = await Promise.all(calls.map((c) => callFunction(c, signal)));
        if (signal.aborted) return;
        calls.forEach((c, i) => history.push({ role: 'tool', id: c.id, name: c.name, content: results[i] }));
      }
      await speaker.done();
    } catch (e) {
      if (!signal.aborted) {
        console.error('[agent] turn failed:', e);
        sendError(ws, `The agent could not respond: ${e.message}`, 'ThinkError', 'THINK_FAILED');
      }
    } finally {
      if (turn === t) { turn = null; agentSpeaking = false; }
    }
  }

  async function callFunction(call, signal) {
    if (call.input?.__invalid) return JSON.stringify({ error: `Invalid arguments: ${call.input.__invalid}` });
    const def = think.functions.find((f) => f.name === call.name);
    // Server-side functions declare an HTTP endpoint; everything else runs in the client.
    if (def?.endpoint?.url) {
      try {
        const method = String(def.endpoint.method || 'POST').toUpperCase();
        const r = await safeFetch(def.endpoint.url, {
          method,
          headers: { 'content-type': 'application/json', ...(def.endpoint.headers || {}) },
          body: method === 'GET' ? undefined : JSON.stringify(call.input),
          signal,
          timeoutMs: FUNCTION_TIMEOUT_MS,
          maxBytes: 5 * 1024 * 1024,
        });
        return (await r.text()).slice(0, 8000);
      } catch (e) {
        return JSON.stringify({ error: e.message });
      }
    }
    sendJson(ws, { type: 'FunctionCallRequest', functions: [{ id: call.id, name: call.name, arguments: JSON.stringify(call.input), client_side: true }] });
    const result = await new Promise((resolve) => {
      pendingFunctions.set(call.id, resolve);
      setTimeout(() => { if (pendingFunctions.delete(call.id)) resolve(JSON.stringify({ error: 'The client did not respond to the function call in time.' })); }, FUNCTION_TIMEOUT_MS);
    });
    return result ?? JSON.stringify({ error: 'Interrupted' });
  }

  // ------------------------------------------------------------ messages
  ws.on('message', (data, isBinary) => {
    if (isBinary) {
      if (feed) feed(data);
      return;
    }
    let msg;
    try { msg = JSON.parse(data.toString()); } catch { return sendError(ws, 'Messages must be JSON.', 'BadRequest'); }
    try {
      switch (msg.type) {
        case 'Settings': {
          if (settings) return sendJson(ws, { type: 'Warning', description: 'Settings were already applied; use UpdatePrompt or UpdateSpeak.', code: 'SETTINGS_ALREADY_APPLIED' });
          applySettings(msg);
          sendJson(ws, { type: 'SettingsApplied' });
          const greeting = msg.agent?.greeting;
          if (greeting) {
            history.push({ role: 'assistant', content: greeting });
            busy = busy.then(() => speakText(greeting));
          }
          break;
        }
        case 'UpdatePrompt':
          prompt = `${prompt}\n${msg.prompt || ''}`.trim();
          sendJson(ws, { type: 'PromptUpdated' });
          break;
        case 'UpdateSpeak':
          voice = resolveVoice(msg.speak?.provider?.model).id;
          sendJson(ws, { type: 'SpeakUpdated' });
          break;
        case 'InjectAgentMessage': {
          const text = String(msg.message || msg.content || '').trim();
          if (!text) break;
          if (agentSpeaking) return sendJson(ws, { type: 'InjectionRefused', message: 'The agent is currently speaking.' });
          history.push({ role: 'assistant', content: text });
          busy = busy.then(() => speakText(text));
          break;
        }
        case 'InjectUserMessage': {
          const text = String(msg.content || '').trim();
          if (!text) break;
          history.push({ role: 'user', content: text });
          sendJson(ws, { type: 'ConversationText', role: 'user', content: text });
          runTurn({ userDoneAt: Date.now() });
          break;
        }
        case 'FunctionCallResponse': {
          const resolve = pendingFunctions.get(msg.id);
          if (resolve) { pendingFunctions.delete(msg.id); resolve(typeof msg.content === 'string' ? msg.content : JSON.stringify(msg.content)); }
          break;
        }
        case 'KeepAlive': break;
        default:
          sendJson(ws, { type: 'Warning', description: `Unknown message type "${msg.type}".`, code: 'UNKNOWN_MESSAGE_TYPE' });
      }
    } catch (e) {
      sendError(ws, e.message, 'BadRequest', 'INVALID_SETTINGS');
    }
  });

  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    closed = true;
    interrupt();
    decoder?.kill();
    const seconds = appliedAt ? (Date.now() - appliedAt) / 1000 : 0;
    logRequest({
      id: requestId, projectId: key.project_id, apiKeyId: key.id, keyComment: key.comment, source: key.ephemeral ? 'playground' : 'api',
      endpoint: 'agent', method: 'WS', path: '/v1/agent/converse', model: settings ? `${listenModel} · ${think.model || think.provider} · ${voice}` : null,
      status: 101, durationSec: seconds, tokensIn: llmTokens.input, tokensOut: llmTokens.output,
      cost: agentCost({ minutes: seconds / 60, byoLlm: Boolean(think.endpoint?.url), plan: key.plan }),
      features: { listen: listenModel, think: think.provider, speak: voice, functions: (think.functions || []).map((f) => f.name) }, responseMs: Date.now() - connectedAt,
    });
    release();
  };
  ws.on('close', finish);
  ws.on('error', finish);
}

function concat(chunks, len) {
  const out = new Float32Array(len);
  let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}

const sentences = (text) => text.match(/[^.!?]+[.!?]+|[^.!?]+$/g) || [text];
