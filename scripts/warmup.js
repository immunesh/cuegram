// Downloads and loads every model once so the first real request is fast.
// Usage: npm run warmup            (add --all to include cue-pro and the local LLM)
import { loadStt } from '../server/engines/stt.js';
import { loadTts } from '../server/engines/tts.js';
import { loadDiarizer } from '../server/engines/diarize.js';
import { loadLocalLlm } from '../server/engines/llm.js';
import { config } from '../server/config.js';

const all = process.argv.includes('--all');
const jobs = [
  ['Cue Lite (speech-to-text)', () => loadStt('cue-lite')],
  ['Cue Base (speech-to-text)', () => loadStt('cue-base')],
  ['Lyra voices (text-to-speech)', loadTts],
  ['Speaker diarization', loadDiarizer],
];
if (all) jobs.push(['Cue Pro (speech-to-text)', () => loadStt('cue-pro')]);
if (all && config.localLlmEnabled) jobs.push(['Local LLM (Qwen 2.5 0.5B)', loadLocalLlm]);

console.log(`Downloading models into ${config.modelsDir}\n`);
for (const [label, load] of jobs) {
  const t = Date.now();
  process.stdout.write(`  ${label} … `);
  try {
    await load();
    console.log(`ready (${((Date.now() - t) / 1000).toFixed(1)}s)`);
  } catch (e) {
    console.log(`FAILED: ${e.message}`);
    process.exitCode = 1;
  }
}
if (!all) console.log('\nRun "npm run warmup -- --all" to also fetch Cue Pro and the local LLM (~1.1 GB more).');
