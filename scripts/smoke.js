// End-to-end check of every API surface against a running server.
// Usage: CUEGRAM_API_KEY=... node scripts/smoke.js   (CUEGRAM_URL defaults to http://127.0.0.1:4000)
import WebSocket from 'ws';

const BASE = process.env.CUEGRAM_URL || 'http://127.0.0.1:4000';
const KEY = process.env.CUEGRAM_API_KEY;
if (!KEY) {
  console.error('Set CUEGRAM_API_KEY to an API key from the console (API Keys page).');
  process.exit(1);
}
const WS_BASE = BASE.replace(/^http/, 'ws');
const auth = { Authorization: `Token ${KEY}` };
const ok = (label, extra = '') => console.log(`  ✓ ${label}${extra ? ' — ' + extra : ''}`);
const step = (label) => console.log(`\n${label}`);

async function speakPcm(text, model) {
  const r = await fetch(`${BASE}/v1/speak?model=${model}&encoding=linear16&container=none&sample_rate=16000`, {
    method: 'POST', headers: { ...auth, 'content-type': 'application/json' }, body: JSON.stringify({ text }),
  });
  if (!r.ok) throw new Error(`speak failed: ${r.status} ${await r.text()}`);
  return Buffer.from(await r.arrayBuffer());
}

function wav(pcm, rate = 16000) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVE', 8); h.write('fmt ', 12);
  h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

const silence = (sec) => Buffer.alloc(Math.round(sec * 16000) * 2);

async function main() {
  step('1. Models');
  const models = await (await fetch(`${BASE}/v1/models`)).json();
  ok('GET /v1/models', `${models.stt.length} STT models, ${models.tts.length} voices`);

  step('2. Text-to-speech (two voices for a dialogue)');
  const lines = [
    ['lyra-heart-en', 'Thanks for calling Cuegram support. My name is Heart. How can I help you today?'],
    ['lyra-michael-en', 'Hi. My invoice shows a charge of forty nine dollars that I do not recognize.'],
    ['lyra-heart-en', 'I am sorry about that. Let me look into the charge on your account right now.'],
    ['lyra-michael-en', 'Great, thank you. I would really appreciate a refund if it was a mistake.'],
  ];
  const parts = [];
  for (const [voice, text] of lines) {
    parts.push(await speakPcm(text, voice), silence(0.7));
  }
  const dialogue = Buffer.concat(parts);
  ok('POST /v1/speak', `${(dialogue.length / 32000).toFixed(1)}s of audio`);

  step('3. Pre-recorded transcription with diarization');
  const t0 = Date.now();
  const res = await fetch(`${BASE}/v1/listen?model=cue-base&smart_format=true&diarize=true&utterances=true&summarize=v2&sentiment=true`, {
    method: 'POST', headers: { ...auth, 'content-type': 'audio/wav' }, body: wav(dialogue),
  });
  const j = await res.json();
  if (!res.ok) throw new Error(JSON.stringify(j));
  ok('POST /v1/listen', `${((Date.now() - t0) / 1000).toFixed(1)}s for ${j.metadata.duration}s of audio`);
  for (const u of j.results.utterances) console.log(`    [speaker ${u.speaker}] ${u.transcript}`);
  console.log(`    summary: ${j.results.summary.short}`);
  console.log(`    sentiment: ${j.results.sentiments.average.sentiment} (${j.results.sentiments.average.sentiment_score})`);

  step('4. Live transcription over WebSocket');
  await new Promise((resolve, reject) => {
    const ws = new WebSocket(`${WS_BASE}/v1/listen?model=cue-base&encoding=linear16&sample_rate=16000&interim_results=true&punctuate=true&endpointing=400&utterance_end_ms=1000`, { headers: auth });
    let interim = 0;
    ws.on('open', async () => {
      const chunk = 3200; // 100ms
      for (let i = 0; i < dialogue.length; i += chunk) {
        ws.send(dialogue.subarray(i, i + chunk));
        await new Promise((r) => setTimeout(r, 50)); // 2x real time
      }
      ws.send(JSON.stringify({ type: 'CloseStream' }));
    });
    ws.on('message', (data) => {
      const m = JSON.parse(data.toString());
      if (m.type === 'Results' && !m.is_final) interim++;
      if (m.type === 'Results' && m.is_final && m.channel.alternatives[0].transcript) console.log(`    final @${m.start.toFixed(1)}s: ${m.channel.alternatives[0].transcript}`);
      if (m.type === 'Metadata') ok('streaming /v1/listen', `${interim} interim results, ${m.duration}s billed`);
      if (m.type === 'Error') reject(new Error(m.description));
    });
    ws.on('close', resolve);
    ws.on('error', reject);
  });

  step('5. Streaming text-to-speech over WebSocket');
  await new Promise((resolve, reject) => {
    const ws = new WebSocket(`${WS_BASE}/v1/speak?model=lyra-nova-en&encoding=linear16&sample_rate=24000`, { headers: auth });
    let bytes = 0;
    const t = Date.now();
    let firstByte = 0;
    ws.on('open', () => {
      ws.send(JSON.stringify({ type: 'Speak', text: 'Streaming speech arrives sentence by sentence. ' }));
      ws.send(JSON.stringify({ type: 'Speak', text: 'That keeps latency low for voice agents.' }));
      ws.send(JSON.stringify({ type: 'Flush' }));
    });
    ws.on('message', (data, isBinary) => {
      if (isBinary) { bytes += data.length; firstByte ||= Date.now() - t; return; }
      const m = JSON.parse(data.toString());
      if (m.type === 'Flushed') { ok('streaming /v1/speak', `${(bytes / 48000).toFixed(1)}s audio, first audio after ${firstByte}ms`); ws.send(JSON.stringify({ type: 'Close' })); }
      if (m.type === 'Error') reject(new Error(m.description));
    });
    ws.on('close', resolve);
    ws.on('error', reject);
  });

  step('6. Text intelligence');
  const read = await (await fetch(`${BASE}/v1/read?summarize=true&topics=true&intents=true&sentiment=true`, {
    method: 'POST', headers: { ...auth, 'content-type': 'application/json' },
    body: JSON.stringify({ text: 'I ordered a blender two weeks ago and it still has not arrived. This is really frustrating. Can you send a replacement or refund my money? I have been a loyal customer for years.' }),
  })).json();
  ok('POST /v1/read', `summary: "${read.results.summary.text}" · sentiment ${read.results.sentiments.average.sentiment}`);

  step('7. Voice agent (text injection → spoken reply)');
  await new Promise((resolve, reject) => {
    const ws = new WebSocket(`${WS_BASE}/v1/agent/converse`, { headers: auth });
    let audio = 0;
    const timer = setTimeout(() => { ws.close(); reject(new Error('agent timed out')); }, 120000);
    ws.on('message', (data, isBinary) => {
      if (isBinary) { audio += data.length; return; }
      const m = JSON.parse(data.toString());
      if (m.type === 'Welcome') {
        ws.send(JSON.stringify({
          type: 'Settings',
          audio: { input: { encoding: 'linear16', sample_rate: 16000 }, output: { encoding: 'linear16', sample_rate: 24000 } },
          agent: { listen: { provider: { type: 'cuegram', model: 'cue-lite' } }, think: { prompt: 'You are a concise assistant.' }, speak: { provider: { type: 'cuegram', model: 'lyra-heart-en' } } },
        }));
      }
      if (m.type === 'SettingsApplied') ws.send(JSON.stringify({ type: 'InjectUserMessage', content: 'In one sentence, what is the capital of France?' }));
      if (m.type === 'ConversationText') console.log(`    ${m.role}: ${m.content}`);
      if (m.type === 'AgentStartedSpeaking') console.log(`    latency: ${m.total_latency.toFixed(2)}s total, ${m.ttt_latency.toFixed(2)}s to first token`);
      if (m.type === 'AgentAudioDone') { ok('agent /v1/agent/converse', `${(audio / 48000).toFixed(1)}s of spoken reply`); clearTimeout(timer); ws.close(); }
      if (m.type === 'Error') { clearTimeout(timer); reject(new Error(m.description)); }
    });
    ws.on('close', resolve);
    ws.on('error', reject);
  });

  step('8. Management API');
  const projects = await (await fetch(`${BASE}/v1/projects`, { headers: auth })).json();
  const pid = projects.projects[0].project_id;
  const usage = await (await fetch(`${BASE}/v1/projects/${pid}/usage`, { headers: auth })).json();
  const bal = await (await fetch(`${BASE}/v1/projects/${pid}/balances`, { headers: auth })).json();
  ok('GET /v1/projects/:id/usage', `${usage.totals.requests} requests, $${usage.totals.cost.toFixed(4)} spent, balance $${bal.balances[0].amount.toFixed(2)}`);

  console.log('\nAll checks passed.');
}

main().catch((e) => {
  console.error('\nSmoke test failed:', e.message);
  process.exit(1);
});
