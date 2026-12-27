import { AutoProcessor, AutoModel } from '@huggingface/transformers';
import { serialize, modelStatus, trackProgress } from './runtime.js';
import { SAMPLE_RATE } from './audio.js';

// Speaker diarization: WavLM x-vector embeddings over speech windows, then
// clustering on cosine similarity. Windows of ~2-3 s separate voices far more
// reliably than single short phrases, so long windows are clustered first and
// short phrases are attached to the nearest speaker afterwards.
const REPO = 'Xenova/wavlm-base-plus-sv';
const SAME_SPEAKER = Number(process.env.DIARIZE_THRESHOLD || 0.86); // tuned on multi-voice test dialogues; raise to split similar voices
const WINDOW = 2.5;
const HOP = 1.25;
const RELIABLE = 1.6; // seconds of speech needed for a window to seed a cluster
let loading = null;

export function loadDiarizer() {
  if (!loading) {
    const progress = trackProgress('diarizer');
    loading = Promise.all([
      AutoProcessor.from_pretrained(REPO, { progress_callback: progress }),
      AutoModel.from_pretrained(REPO, { dtype: 'q8', device: 'cpu', progress_callback: progress }),
    ]).then(([processor, model]) => {
      modelStatus.diarizer = { state: 'ready', progress: 100 };
      return { processor, model };
    }).catch((e) => {
      loading = null;
      modelStatus.diarizer = { state: 'error', error: e.message };
      throw e;
    });
  }
  return loading;
}

/** Phrases: runs of words without a noticeable pause. */
function phrases(words) {
  const out = [];
  let cur = [];
  words.forEach((w, i) => {
    const prev = cur[cur.length - 1];
    if (prev && (w.start - prev.w.end > 0.3 || (/[.?!]$/.test(prev.w.text) && w.start - prev.w.end > 0.12))) { out.push(cur); cur = []; }
    cur.push({ w, i });
  });
  if (cur.length) out.push(cur);
  return out.map((p) => ({ start: p[0].w.start, end: p[p.length - 1].w.end, idx: p.map((x) => x.i) }));
}

const cosine = (a, b) => {
  let d = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { d += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  return d / (Math.sqrt(na * nb) || 1);
};

async function embed(samples) {
  const { processor, model } = await loadDiarizer();
  return serialize('diarizer', async () => {
    const inputs = await processor(samples);
    const { embeddings } = await model(inputs);
    return Array.from(embeddings.data);
  });
}

/**
 * Assign a speaker index to each word. `words` are recognizer words
 * ({ text, start, end }) for one channel; `samples` is that channel's audio.
 */
export async function diarize(words, samples) {
  if (!words.length) return [];
  const phr = phrases(words);

  // 1. Windows inside each phrase (never spanning a pause, where turns change).
  const windows = [];
  for (const [pi, p] of phr.entries()) {
    const dur = p.end - p.start;
    if (dur <= WINDOW) windows.push({ pi, start: p.start, end: p.end });
    else for (let s = p.start; s < p.end - 0.5; s += HOP) windows.push({ pi, start: s, end: Math.min(p.end, s + WINDOW) });
  }
  for (const w of windows) {
    const a = Math.max(0, Math.floor(w.start * SAMPLE_RATE));
    const b = Math.min(samples.length, Math.ceil(w.end * SAMPLE_RATE));
    w.dur = (b - a) / SAMPLE_RATE;
    w.vec = w.dur >= 0.25 ? await embed(samples.subarray(a, b)) : null;
  }

  // 2. Agglomerative clustering of reliable windows (centroid linkage).
  const clusters = windows.filter((w) => w.vec && w.dur >= RELIABLE).map((w) => ({ vec: w.vec, weight: w.dur, members: [w] }));
  for (;;) {
    let best = -1, bi = -1, bj = -1;
    for (let i = 0; i < clusters.length; i++) for (let j = i + 1; j < clusters.length; j++) {
      const sim = cosine(clusters[i].vec, clusters[j].vec);
      if (sim > best) { best = sim; bi = i; bj = j; }
    }
    if (bi < 0 || best < SAME_SPEAKER) break;
    const a = clusters[bi], b = clusters[bj];
    const total = a.weight + b.weight;
    a.vec = a.vec.map((v, k) => (v * a.weight + b.vec[k] * b.weight) / total);
    a.weight = total;
    a.members.push(...b.members);
    clusters.splice(bj, 1);
  }
  // Tiny clusters (< 2 s of speech) are usually noise; fold them into the nearest big one.
  const big = clusters.filter((c) => c.weight >= 2);
  const centroids = (big.length ? big : clusters).map((c) => c.vec);

  // 3. Every window (including short ones) takes its nearest centroid.
  for (const w of windows) {
    if (!w.vec || !centroids.length) { w.label = null; continue; }
    let best = -2;
    centroids.forEach((c, k) => { const s = cosine(w.vec, c); if (s > best) { best = s; w.label = k; } });
    w.sim = best;
  }

  // 4. Phrase label = duration-weighted vote of its windows; unlabeled phrases inherit a neighbour.
  const phraseLabel = phr.map((_, pi) => {
    const votes = new Map();
    for (const w of windows) if (w.pi === pi && w.label != null) votes.set(w.label, (votes.get(w.label) || 0) + w.dur * Math.max(0.1, w.sim));
    let label = null, top = 0;
    for (const [k, v] of votes) if (v > top) { top = v; label = k; }
    return label;
  });
  for (let i = 0; i < phraseLabel.length; i++) {
    if (phraseLabel[i] !== null) continue;
    for (let k = 1; k < phraseLabel.length; k++) {
      if (phraseLabel[i - k] != null) { phraseLabel[i] = phraseLabel[i - k]; break; }
      if (phraseLabel[i + k] != null) { phraseLabel[i] = phraseLabel[i + k]; break; }
    }
    if (phraseLabel[i] === null) phraseLabel[i] = 0;
  }

  // 5. Renumber speakers by first appearance.
  const order = new Map();
  const labels = new Array(words.length).fill(0);
  phr.forEach((p, pi) => {
    if (!order.has(phraseLabel[pi])) order.set(phraseLabel[pi], order.size);
    for (const i of p.idx) labels[i] = order.get(phraseLabel[pi]);
  });
  return labels;
}
