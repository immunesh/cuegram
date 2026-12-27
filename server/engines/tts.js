import { KokoroTTS } from 'kokoro-js';
import { TTS_VOICES, DEFAULT_TTS } from '../catalog.js';
import { HttpError } from '../auth.js';
import { serialize, modelStatus, trackProgress } from './runtime.js';

export const TTS_SAMPLE_RATE = 24000;
const REPO = 'onnx-community/Kokoro-82M-v1.0-ONNX';
let loading = null;

export function loadTts() {
  if (!loading) {
    loading = KokoroTTS.from_pretrained(REPO, { dtype: 'q8', device: 'cpu', progress_callback: trackProgress('tts') })
      .then((tts) => {
        modelStatus.tts = { state: 'ready', progress: 100 };
        return tts;
      })
      .catch((e) => {
        loading = null;
        modelStatus.tts = { state: 'error', error: e.message };
        throw e;
      });
  }
  return loading;
}

export function resolveVoice(model) {
  const id = model || DEFAULT_TTS;
  const v = TTS_VOICES[id];
  if (!v) throw new HttpError(400, `Unknown voice model "${model}". See GET /v1/models for available voices.`);
  return { id, ...v };
}

/** Split text into sentence-sized pieces; the model sounds best and starts faster on short inputs. */
export function splitSentences(text, max = 280) {
  const parts = text.replace(/\s+/g, ' ').trim().split(/(?<=[.!?。！？]["')\]]*)\s+/);
  const out = [];
  for (let p of parts.map((s) => s.trim()).filter(Boolean)) {
    while (p.length > max) {
      let cut = p.lastIndexOf(',', max);
      if (cut < max * 0.4) cut = p.lastIndexOf(' ', max);
      if (cut <= 0) cut = max;
      out.push(p.slice(0, cut + 1).trim());
      p = p.slice(cut + 1).trim();
    }
    if (p) out.push(p);
  }
  return out;
}

/** Synthesize one sentence/piece. Returns Float32Array at 24 kHz. */
export async function synthesizePiece(text, { model, speed = 1 } = {}) {
  const voice = resolveVoice(model);
  const tts = await loadTts();
  const raw = await serialize('tts', () => tts.generate(text, { voice: voice.voice, speed: clampSpeed(speed) }));
  return raw.audio;
}

/** Synthesize full text, calling onChunk for each sentence as it is ready. */
export async function synthesize(text, { model, speed = 1, onChunk, signal } = {}) {
  const pieces = splitSentences(text);
  const chunks = [];
  for (const piece of pieces) {
    if (signal?.aborted) break;
    const audio = await synthesizePiece(piece, { model, speed });
    // ~60ms of silence between sentences keeps pacing natural
    const gap = new Float32Array(Math.round(TTS_SAMPLE_RATE * 0.06));
    const joined = new Float32Array(audio.length + gap.length);
    joined.set(audio);
    chunks.push(joined);
    if (onChunk) await onChunk(joined, piece);
  }
  const total = chunks.reduce((n, c) => n + c.length, 0);
  const out = new Float32Array(total);
  let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}

const clampSpeed = (s) => Math.min(2, Math.max(0.5, Number(s) || 1));
