// Generates the playground's sample audio files with the built-in TTS engine.
// Usage: node scripts/make-samples.js
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from '../server/config.js';
import { synthesize, TTS_SAMPLE_RATE } from '../server/engines/tts.js';
import { encodeAudio } from '../server/engines/audio.js';

const SAMPLES = {
  'customer-service': [
    ['lyra-sarah-en', 'Thank you for calling Northwind support, this is Sarah. How can I help you today?'],
    ['lyra-michael-en', "Hi Sarah. I ordered a standing desk two weeks ago, and the tracking says it was delivered on Tuesday, but it never arrived."],
    ['lyra-sarah-en', "I'm sorry to hear that. Can I get your order number, please?"],
    ['lyra-michael-en', "Sure, it's four eight two, nine one seven. And honestly, this is pretty frustrating, I took the day off to wait for it."],
    ['lyra-sarah-en', "I completely understand. I've opened a lost package investigation, and I can ship a replacement today at no charge, or issue a full refund of three hundred and forty nine dollars."],
    ['lyra-michael-en', "A replacement would be great. Can you send the confirmation to michael at example dot com?"],
    ['lyra-sarah-en', 'Done. You will get an email within the hour, and the new desk should arrive by Friday. Is there anything else I can help with?'],
    ['lyra-michael-en', "No, that's everything. Thanks for sorting it out so quickly."],
  ],
  'medical-dictation': [
    ['lyra-george-en', 'This is Doctor Patel dictating a follow up note for patient John Miller, date of birth March fourth, nineteen seventy two.'],
    ['lyra-george-en', 'The patient presents for a three month review of type two diabetes and hypertension. He reports good adherence to metformin five hundred milligrams twice daily and lisinopril ten milligrams once daily.'],
    ['lyra-george-en', 'Blood pressure today is one thirty two over eighty four. Hemoglobin A one C has improved from seven point eight to seven point one percent.'],
    ['lyra-george-en', 'Plan: continue current medications, encourage thirty minutes of walking five days a week, and repeat labs in three months. Follow up sooner if symptoms change.'],
  ],
};

const outDir = path.join(ROOT, 'web', 'public', 'samples');
fs.mkdirSync(outDir, { recursive: true });

for (const [name, lines] of Object.entries(SAMPLES)) {
  const parts = [];
  for (const [voice, text] of lines) {
    parts.push(await synthesize(text, { model: voice }));
    parts.push(new Float32Array(Math.round(TTS_SAMPLE_RATE * 0.55)));
  }
  const total = parts.reduce((n, p) => n + p.length, 0);
  const audio = new Float32Array(total);
  let o = 0;
  for (const p of parts) { audio.set(p, o); o += p.length; }
  const { body } = await encodeAudio(audio, TTS_SAMPLE_RATE, { encoding: 'mp3', bit_rate: 64000 });
  fs.writeFileSync(path.join(outDir, `${name}.mp3`), body);
  console.log(`wrote samples/${name}.mp3 (${(total / TTS_SAMPLE_RATE).toFixed(1)}s)`);
}
