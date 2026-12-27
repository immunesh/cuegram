import { env } from '@huggingface/transformers';
import { config } from '../config.js';

env.cacheDir = config.modelsDir;
env.allowLocalModels = true;

/** Serializes work per key: ONNX sessions are run one inference at a time per model. */
const queues = new Map();
export function serialize(key, fn) {
  const prev = queues.get(key) || Promise.resolve();
  const next = prev.then(fn, fn);
  queues.set(key, next.catch(() => {}));
  return next;
}

/** Model load status, surfaced in /api/status so the UI can show warm-up progress. */
export const modelStatus = {};
export function trackProgress(id) {
  modelStatus[id] = { state: 'loading', progress: 0 };
  const files = {};
  return (p) => {
    if (p.status === 'progress' && p.file) {
      files[p.file] = p.progress || 0;
      const vals = Object.values(files);
      modelStatus[id].progress = Math.round(vals.reduce((a, b) => a + b, 0) / vals.length);
    }
  };
}
