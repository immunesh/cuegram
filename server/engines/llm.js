import Anthropic from '@anthropic-ai/sdk';
import { pipeline, TextStreamer } from '@huggingface/transformers';
import { config } from '../config.js';
import { HttpError } from '../auth.js';
import { safeFetch } from '../safe-fetch.js';
import { serialize, modelStatus, trackProgress } from './runtime.js';

// Provider-neutral chat layer used by the voice agent and intelligence features.
// History items:
//   { role: 'user', content: string }
//   { role: 'assistant', content: string, toolCalls?: [{ id, name, input }], raw?: <provider-native content> }
//   { role: 'tool', id, name, content: string }

export function availableProviders() {
  return {
    anthropic: config.anthropicConfigured,
    open_ai: Boolean(config.openaiBaseUrl && config.openaiModel),
    local: config.localLlmEnabled,
  };
}

export function defaultProvider() {
  const a = availableProviders();
  return a.anthropic ? 'anthropic' : a.open_ai ? 'open_ai' : a.local ? 'local' : null;
}

export function resolveProvider(type) {
  const a = availableProviders();
  const t = type === 'openai' ? 'open_ai' : type;
  if (!t) {
    const d = defaultProvider();
    if (!d) throw new HttpError(400, 'No LLM provider is configured. Set ANTHROPIC_API_KEY, an OpenAI-compatible endpoint, or enable LOCAL_LLM.');
    return d;
  }
  if (!(t in a)) throw new HttpError(400, `Unknown LLM provider "${type}". Use anthropic, open_ai or local.`);
  if (!a[t]) throw new HttpError(400, `The "${t}" LLM provider is not configured on this server.`);
  return t;
}

/**
 * Stream a chat completion. Yields { type: 'text', text } deltas, then a final
 * { type: 'done', message, usage, stopReason } where message is the neutral
 * assistant history item (with toolCalls when the model requested tools).
 */
export async function* streamChat({ provider, ...opts }) {
  // Bring-your-own LLM: an OpenAI-compatible endpoint supplied by the caller.
  if (opts.endpoint?.url) return yield* openaiStream(opts);
  const p = resolveProvider(provider);
  if (p === 'anthropic') yield* anthropicStream(opts);
  else if (p === 'open_ai') yield* openaiStream(opts);
  else yield* localStream(opts);
}

/** One-shot completion that returns parsed JSON matching `schema`. */
export async function completeJson({ provider, system, prompt, schema, signal }) {
  const p = resolveProvider(provider);
  if (p === 'anthropic') {
    const model = config.anthropicModel;
    const response = await anthropic().messages.create(
      { model, max_tokens: 16000, system, output_config: { effort: 'low', format: { type: 'json_schema', schema } }, messages: [{ role: 'user', content: prompt }] },
      { signal },
    );
    if (response.stop_reason === 'refusal') throw new HttpError(422, 'The model declined to analyze this content.');
    const text = response.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
    return { json: JSON.parse(text), usage: { input: response.usage.input_tokens, output: response.usage.output_tokens }, model };
  }
  let text = '';
  let usage = { input: 0, output: 0 };
  const instruction = `${system}\n\nRespond with only a JSON object that matches this JSON Schema:\n${JSON.stringify(schema)}`;
  for await (const ev of streamChat({ provider: p, system: instruction, messages: [{ role: 'user', content: prompt }], json: true, signal })) {
    if (ev.type === 'text') text += ev.text;
    if (ev.type === 'done') usage = ev.usage;
  }
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) throw new Error('Model did not return JSON');
  return { json: JSON.parse(match[0]), usage, model: p === 'local' ? 'qwen2.5-0.5b-instruct' : config.openaiModel };
}

// ---------------------------------------------------------------- Anthropic
let anthropicClient = null;
const anthropic = () => (anthropicClient ||= new Anthropic());

// Server-side refusal fallbacks are available on these model families.
const SUPPORTS_FALLBACK = /^claude-(opus|sonnet|fable)-/;

function toAnthropicMessages(history) {
  const out = [];
  for (const m of history) {
    if (m.role === 'user') out.push({ role: 'user', content: m.content });
    else if (m.role === 'assistant') {
      if (m.raw) out.push({ role: 'assistant', content: m.raw });
      else out.push({ role: 'assistant', content: m.content || '…' });
    } else if (m.role === 'tool') {
      const block = { type: 'tool_result', tool_use_id: m.id, content: m.content };
      const last = out[out.length - 1];
      if (last?.role === 'user' && Array.isArray(last.content) && last.content[0]?.type === 'tool_result') last.content.push(block);
      else out.push({ role: 'user', content: [block] });
    }
  }
  return out;
}

async function* anthropicStream({ model, system, messages, tools = [], signal, maxTokens = 4096, effort = 'low' }) {
  const m = model || config.anthropicModel;
  const params = {
    model: m,
    max_tokens: maxTokens,
    system,
    messages: toAnthropicMessages(messages),
    output_config: { effort },
  };
  if (tools.length) {
    params.tools = tools.map((t) => ({ name: t.name, description: t.description || '', input_schema: t.parameters || { type: 'object', properties: {} }, eager_input_streaming: true }));
  }
  let stream;
  if (SUPPORTS_FALLBACK.test(m)) {
    stream = anthropic().beta.messages.stream({ ...params, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' }, { signal });
  } else {
    stream = anthropic().messages.stream(params, { signal });
  }
  for await (const event of stream) {
    if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') yield { type: 'text', text: event.delta.text };
  }
  const message = await stream.finalMessage();
  const usage = { input: message.usage.input_tokens, output: message.usage.output_tokens };
  if (message.stop_reason === 'refusal') {
    const text = "I'm sorry, I can't help with that.";
    yield { type: 'text', text };
    yield { type: 'done', message: { role: 'assistant', content: text }, usage, stopReason: 'refusal' };
    return;
  }
  const text = message.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  let toolCalls = message.content.filter((b) => b.type === 'tool_use').map((b) => ({ id: b.id, name: b.name, input: b.input }));
  // A tool input cut off at max_tokens can parse as a partial object; never run it.
  if (message.stop_reason === 'max_tokens' && toolCalls.length) toolCalls = [];
  toolCalls = toolCalls.map((c) => ({ ...c, input: validateToolInput(tools.find((t) => t.name === c.name), c.input) }));
  yield { type: 'done', message: { role: 'assistant', content: text, toolCalls, raw: message.content }, usage, stopReason: message.stop_reason };
}

/** Minimal JSON-Schema check: object with required keys of the declared primitive types. */
function validateToolInput(tool, input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { __invalid: 'input is not an object' };
  const schema = tool?.parameters;
  for (const key of schema?.required || []) {
    if (!(key in input)) return { __invalid: `missing required field "${key}"`, ...input };
  }
  for (const [key, def] of Object.entries(schema?.properties || {})) {
    if (!(key in input) || !def?.type) continue;
    const v = input[key];
    const ok = { string: typeof v === 'string', number: typeof v === 'number', integer: Number.isInteger(v), boolean: typeof v === 'boolean', array: Array.isArray(v), object: typeof v === 'object' }[def.type];
    if (ok === false) return { __invalid: `field "${key}" should be ${def.type}`, ...input };
  }
  return input;
}

// ---------------------------------------------------------------- OpenAI-compatible
function toOpenAiMessages(system, history) {
  const out = system ? [{ role: 'system', content: system }] : [];
  for (const m of history) {
    if (m.role === 'user') out.push({ role: 'user', content: m.content });
    else if (m.role === 'assistant') {
      const msg = { role: 'assistant', content: m.content || '' };
      if (m.toolCalls?.length) msg.tool_calls = m.toolCalls.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.input) } }));
      out.push(msg);
    } else if (m.role === 'tool') out.push({ role: 'tool', tool_call_id: m.id, content: m.content });
  }
  return out;
}

async function* openaiStream({ model, system, messages, tools = [], signal, maxTokens = 2048, temperature, json, endpoint }) {
  const url = endpoint?.url || config.openaiBaseUrl.replace(/\/$/, '') + '/chat/completions';
  const headers = endpoint?.url ? { 'content-type': 'application/json', ...(endpoint.headers || {}) } : { 'content-type': 'application/json', authorization: `Bearer ${config.openaiApiKey}` };
  const body = {
    model: model && model !== 'custom' ? model : config.openaiModel,
    messages: toOpenAiMessages(system, messages),
    stream: true,
    stream_options: { include_usage: true },
    max_tokens: maxTokens,
  };
  if (temperature !== undefined && temperature !== null && temperature !== '') body.temperature = Number(temperature);
  if (json) body.response_format = { type: 'json_object' };
  if (tools.length) body.tools = tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description || '', parameters: t.parameters || { type: 'object', properties: {} } } }));
  const request = { method: 'POST', headers, body: JSON.stringify(body), signal };
  // Customer endpoints must be public; the operator's own OPENAI_COMPAT_BASE_URL may be local (e.g. Ollama).
  const res = endpoint?.url ? await safeFetch(url, { ...request, timeoutMs: 120000, maxBytes: 20 * 1024 * 1024 }) : await fetch(url, request);
  if (!res.ok) throw new Error(`LLM endpoint returned ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const decoder = new TextDecoder();
  let buf = '';
  let text = '';
  const calls = {};
  let usage = { input: 0, output: 0 };
  for await (const chunk of res.body) {
    buf += decoder.decode(chunk, { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (data === '[DONE]') continue;
      let ev;
      try { ev = JSON.parse(data); } catch { continue; }
      if (ev.usage) usage = { input: ev.usage.prompt_tokens || 0, output: ev.usage.completion_tokens || 0 };
      const delta = ev.choices?.[0]?.delta;
      if (!delta) continue;
      if (delta.content) { text += delta.content; yield { type: 'text', text: delta.content }; }
      for (const tc of delta.tool_calls || []) {
        const c = (calls[tc.index] ||= { id: tc.id, name: '', args: '' });
        if (tc.id) c.id = tc.id;
        if (tc.function?.name) c.name += tc.function.name;
        if (tc.function?.arguments) c.args += tc.function.arguments;
      }
    }
  }
  const toolCalls = Object.values(calls).map((c) => {
    let input;
    try { input = JSON.parse(c.args || '{}'); } catch { input = { __invalid: 'arguments were not valid JSON' }; }
    return { id: c.id || crypto.randomUUID(), name: c.name, input: validateToolInput(tools.find((t) => t.name === c.name), input) };
  });
  yield { type: 'done', message: { role: 'assistant', content: text, toolCalls }, usage, stopReason: toolCalls.length ? 'tool_use' : 'end_turn' };
}

// ---------------------------------------------------------------- Local (on-device)
let localLoading = null;
export function loadLocalLlm() {
  if (!localLoading) {
    localLoading = pipeline('text-generation', config.localLlmModel, { dtype: 'q4', device: 'cpu', progress_callback: trackProgress('llm') })
      .then((gen) => { modelStatus.llm = { state: 'ready', progress: 100 }; return gen; })
      .catch((e) => { localLoading = null; modelStatus.llm = { state: 'error', error: e.message }; throw e; });
  }
  return localLoading;
}

async function* localStream({ system, messages, signal, maxTokens = 320, temperature }) {
  const gen = await loadLocalLlm();
  const chat = [{ role: 'system', content: system || 'You are a helpful assistant.' }];
  for (const m of messages) {
    if (m.role === 'tool') chat.push({ role: 'user', content: `Result of ${m.name}: ${m.content}` });
    else chat.push({ role: m.role, content: m.content || '' });
  }
  const queue = [];
  let wake = null;
  let finished = false;
  let failure = null;
  const push = (t) => { queue.push(t); wake?.(); };
  const streamer = new TextStreamer(gen.tokenizer, { skip_prompt: true, skip_special_tokens: true, callback_function: push });
  const t = Number(temperature);
  const job = serialize('llm', () =>
    gen(chat, { max_new_tokens: maxTokens, do_sample: t > 0, temperature: t > 0 ? t : undefined, streamer }),
  ).then(() => { finished = true; wake?.(); }, (e) => { failure = e; finished = true; wake?.(); });
  let text = '';
  while (!finished || queue.length) {
    if (signal?.aborted) break;
    if (!queue.length) { await new Promise((r) => (wake = r)); wake = null; continue; }
    const piece = queue.shift();
    text += piece;
    yield { type: 'text', text: piece };
  }
  await job;
  if (failure) throw failure;
  const approx = (s) => Math.ceil(s.length / 4);
  yield { type: 'done', message: { role: 'assistant', content: text.trim(), toolCalls: [] }, usage: { input: approx(JSON.stringify(chat)), output: approx(text) }, stopReason: 'end_turn' };
}
