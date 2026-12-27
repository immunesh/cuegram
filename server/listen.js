import crypto from 'node:crypto';
import { STT_MODELS } from './catalog.js';
import { transcribe, resolveSttModel } from './engines/stt.js';
import { diarize } from './engines/diarize.js';
import { toWords, applyFeatures, buildUtterances } from './engines/postprocess.js';
import { analyze, averageSentiment } from './engines/intelligence.js';
import { parseSampleRate } from './engines/audio.js';
import { HttpError } from './auth.js';

const BOOL = ['punctuate', 'smart_format', 'diarize', 'utterances', 'paragraphs', 'profanity_filter', 'filler_words', 'numerals', 'multichannel', 'summarize', 'topics', 'intents', 'sentiment', 'detect_entities', 'detect_language', 'interim_results', 'vad_events', 'dictation', 'measurements', 'no_delay'];

const asBool = (v) => {
  if (Array.isArray(v)) v = v[v.length - 1];
  if (v === undefined) return undefined;
  if (v === '' || v === true) return true;
  return !['false', '0', 'no', 'off'].includes(String(v).toLowerCase());
};
const asList = (v) => (v === undefined ? [] : (Array.isArray(v) ? v : [v]).flatMap((x) => String(x).split(',')).map((s) => s.trim()).filter(Boolean));

/** Normalise query parameters into feature options. */
export function parseListenOptions(q) {
  const o = { model: q.model ? String(q.model) : undefined, language: q.language ? String(q.language) : 'en' };
  for (const k of BOOL) o[k] = asBool(q[k]);
  if (q.summarize === 'v2') o.summarize = true;
  o.keyterm = asList(q.keyterm);
  o.keywords = asList(q.keywords);
  o.search = asList(q.search);
  o.replace = asList(q.replace);
  o.redact = asList(q.redact).map((r) => (r === 'true' ? 'pii' : r)).filter((r) => r !== 'false');
  o.custom_topic = asList(q.custom_topic);
  o.custom_intent = asList(q.custom_intent);
  o.custom_topic_mode = q.custom_topic_mode;
  o.custom_intent_mode = q.custom_intent_mode;
  o.utt_split = Number(q.utt_split) || 0.8;
  o.tag = asList(q.tag);
  o.callback = q.callback ? String(q.callback) : undefined;
  o.encoding = q.encoding ? String(q.encoding) : undefined;
  o.sample_rate = parseSampleRate(q.sample_rate);
  o.channels = q.channels ? Number(q.channels) : undefined;
  if (o.channels !== undefined && !(Number.isInteger(o.channels) && o.channels >= 1 && o.channels <= 16)) throw new HttpError(400, 'channels must be a whole number from 1 to 16.');
  o.endpointing = q.endpointing === 'false' ? false : q.endpointing !== undefined ? Number(q.endpointing) : undefined;
  o.utterance_end_ms = q.utterance_end_ms ? Number(q.utterance_end_ms) : undefined;
  if (o.smart_format) o.punctuate = true;
  if (o.utterances || o.paragraphs || o.diarize) o.punctuate = o.punctuate ?? true;
  if (o.summarize || o.topics || o.intents || o.sentiment || o.detect_entities) o.punctuate = true;
  o.model = resolveSttModel(o.model);
  return o;
}

/** Billable add-on flags for the price book. */
export function billableFeatures(o) {
  return { redact: o.redact.length > 0, keyterm: o.keyterm.length > 0, diarize: !!o.diarize, detect_entities: !!o.detect_entities };
}

export function enabledFeatures(o) {
  const f = {};
  for (const k of BOOL) if (o[k]) f[k] = true;
  for (const k of ['keyterm', 'search', 'replace', 'redact', 'custom_topic', 'custom_intent']) if (o[k]?.length) f[k] = o[k];
  return f;
}

export function modelInfo(model) {
  const m = STT_MODELS[model];
  const id = crypto.createHash('sha1').update(model).digest('hex');
  const uuid = `${id.slice(0, 8)}-${id.slice(8, 12)}-${id.slice(12, 16)}-${id.slice(16, 20)}-${id.slice(20, 32)}`;
  return { uuid, info: { name: model, version: m.version, arch: m.arch } };
}

/** Transcribe one channel and apply word-level features. */
export async function processChannel(samples, o, { offset = 0 } = {}) {
  const { words: raw } = await transcribe(samples, { model: o.model, language: o.language, offset });
  let labels = null;
  if (o.diarize && raw.length) {
    try {
      labels = await diarize(raw, samples);
    } catch (e) {
      console.warn('[diarize] failed, labelling all words as speaker 0:', e.message);
      labels = raw.map(() => 0);
    }
  }
  let i = 0;
  const words = toWords(raw, labels ? { speakerOf: () => labels[i++] } : {});
  return applyFeatures(words, o);
}

function entitiesToWords(entities, alt) {
  // Map character offsets in the punctuated transcript back to word indices.
  const starts = [];
  let pos = 0;
  alt.words.forEach((w) => { starts.push(pos); pos += (w.punctuated_word || w.word).length + 1; });
  const wordAt = (c) => { let i = 0; while (i + 1 < starts.length && starts[i + 1] <= c) i++; return i; };
  return entities.map((e) => ({
    label: e.label, value: e.value, confidence: e.confidence,
    start_word: e.start_char >= 0 ? wordAt(e.start_char) : null,
    end_word: e.end_char >= 0 ? wordAt(Math.max(0, e.end_char - 1)) : null,
  }));
}

/**
 * Full pre-recorded pipeline. `decoded` = { channels: Float32Array[], duration }.
 * Returns { response, usage } where response matches the /v1/listen schema.
 */
export async function transcribeFile(decoded, o, { requestId, sha256 }) {
  const channels = [];
  for (const samples of decoded.channels) {
    const alt = await processChannel(samples, o);
    const { search, ...alternative } = alt;
    channels.push({ ...(search ? { search } : {}), alternatives: [{ ...alternative, languages: o.language === 'multi' ? [] : [o.language] }] });
  }

  const results = { channels };
  if (o.utterances) {
    results.utterances = channels.flatMap((c, ci) => buildUtterances(c.alternatives[0].words, { splitSec: o.utt_split, channel: ci, punctuated: o.punctuate }))
      .sort((a, b) => a.start - b.start);
  }

  const { uuid, info } = modelInfo(o.model);
  const metadata = {
    transaction_key: 'deprecated', request_id: requestId, sha256, created: new Date().toISOString(),
    duration: Math.round(decoded.duration * 1000) / 1000, channels: decoded.channels.length,
    models: [uuid], model_info: { [uuid]: info },
  };
  if (o.tag.length) metadata.tags = o.tag;

  let usage = { input: 0, output: 0 };
  const fullText = channels.map((c) => c.alternatives[0].transcript).join('\n');
  if (o.summarize || o.topics || o.intents || o.sentiment || o.detect_entities) {
    const { result, engine, usage: u } = await analyze(fullText, { ...o, source: 'audio' });
    usage = u;
    const intelInfo = { model_uuid: engine || 'cuegram-analyzer', input_tokens: u.input, output_tokens: u.output };
    if (o.summarize) { results.summary = { result: 'success', short: result.summary || '' }; metadata.summary_info = intelInfo; }
    if (o.topics) { results.topics = { segments: result.topics || [] }; metadata.topics_info = intelInfo; }
    if (o.intents) { results.intents = { segments: result.intents || [] }; metadata.intents_info = intelInfo; }
    if (o.sentiment) { results.sentiments = { segments: result.sentiments || [], average: averageSentiment(result.sentiments) }; metadata.sentiment_info = intelInfo; }
    if (o.detect_entities) channels[0].alternatives[0].entities = entitiesToWords(result.entities || [], channels[0].alternatives[0]);
  }
  return { response: { metadata, results }, usage };
}
