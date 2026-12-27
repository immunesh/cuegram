import { pipeline } from '@huggingface/transformers';
import { STT_MODELS, DEFAULT_STT } from '../catalog.js';
import { HttpError } from '../auth.js';
import { serialize, modelStatus, trackProgress } from './runtime.js';
import { SAMPLE_RATE, splitOnSilence } from './audio.js';

const loaded = new Map();

export function resolveSttModel(id) {
  const key = id || DEFAULT_STT;
  if (!STT_MODELS[key]) throw new HttpError(400, `Unknown model "${id}". Available: ${Object.keys(STT_MODELS).join(', ')}.`);
  return key;
}

export function loadStt(id) {
  const key = resolveSttModel(id);
  if (!loaded.has(key)) {
    const p = pipeline('automatic-speech-recognition', STT_MODELS[key].repo, {
      dtype: { encoder_model: 'fp32', decoder_model_merged: 'q4' },
      device: 'cpu',
      progress_callback: trackProgress(key),
    }).then((asr) => {
      modelStatus[key] = { state: 'ready', progress: 100 };
      return asr;
    }).catch((e) => {
      loaded.delete(key);
      modelStatus[key] = { state: 'error', error: e.message };
      throw e;
    });
    loaded.set(key, p);
  }
  return loaded.get(key);
}

const whisperLanguage = (lang) => {
  if (!lang || lang === 'multi') return undefined;
  return lang.split('-')[0].toLowerCase();
};

/**
 * Transcribe 16 kHz mono float32 audio. Long audio is chunked at quiet points
 * so word timestamps stay accurate. Returns { words, text } with times in seconds.
 */
export async function transcribe(samples, { model, language, offset = 0 } = {}) {
  const key = resolveSttModel(model);
  const asr = await loadStt(key);
  const words = [];
  for (const chunk of splitOnSilence(samples)) {
    const piece = samples.subarray(chunk.start, chunk.end);
    if (piece.length < SAMPLE_RATE * 0.1) continue;
    const base = offset + chunk.start / SAMPLE_RATE;
    const result = await serialize(`stt:${key}`, () =>
      asr(piece, { return_timestamps: 'word', language: whisperLanguage(language), task: 'transcribe' }),
    );
    for (const c of result.chunks || []) {
      const text = c.text.trim();
      if (!text || isHallucination(text)) continue;
      const [s, e] = c.timestamp;
      words.push({ text, start: round(base + (s ?? 0)), end: round(base + (e ?? s ?? 0)) });
    }
  }
  return { words: dropRepeats(words) };
}

const round = (n) => Math.round(n * 1000) / 1000;

// Whisper occasionally emits caption artefacts on silence/music.
const ARTEFACTS = /^(\[.*\]|\(.*\)|♪+|subtitles? by.*|thank you for watching.*)$/i;
function isHallucination(text) {
  return ARTEFACTS.test(text);
}

// Collapse runaway loops ("the the the the ...") that whisper can produce on noise.
function dropRepeats(words) {
  const out = [];
  let run = 0;
  for (const w of words) {
    const prev = out[out.length - 1];
    if (prev && prev.text.toLowerCase() === w.text.toLowerCase()) {
      if (++run >= 3) continue;
    } else run = 0;
    out.push(w);
  }
  return out;
}
