import { spawn } from 'node:child_process';
import ffmpegPath from 'ffmpeg-static';
import { HttpError } from '../auth.js';

export const SAMPLE_RATE = 16000;

// Raw (headerless) encodings a client may declare with ?encoding=...
const RAW_FORMATS = { linear16: 's16le', linear32: 's32le', mulaw: 'mulaw', alaw: 'alaw', 'pcm_f32le': 'f32le' };

/** Validates a client-supplied sample rate. Returns undefined when it was not given. */
export function parseSampleRate(value, { min = 8000, max = 192000, name = 'sample_rate' } = {}) {
  if (value === undefined || value === null || value === '') return undefined;
  const rate = Number(value);
  if (!Number.isInteger(rate) || rate < min || rate > max) throw new HttpError(400, `${name} must be a whole number from ${min} to ${max}.`);
  return rate;
}
export const parseOutputRate = (value, name) => parseSampleRate(value, { max: 48000, name });

function inputArgs({ encoding, sample_rate, channels } = {}) {
  if (encoding && RAW_FORMATS[encoding]) {
    if (!sample_rate) throw new HttpError(400, `sample_rate is required when encoding=${encoding}.`);
    return ['-f', RAW_FORMATS[encoding], '-ar', String(sample_rate), '-ac', String(channels || 1)];
  }
  return [];
}

function parseChannels(stderr) {
  const m = stderr.match(/Audio:[^\n]*?,\s*\d+ Hz,\s*([^,\n]+)/);
  if (!m) return 1;
  const layout = m[1].trim();
  if (layout === 'mono') return 1;
  if (layout === 'stereo') return 2;
  const n = layout.match(/(\d+) channels/);
  if (n) return Number(n[1]);
  const dot = layout.match(/^(\d+)\.(\d+)/);
  if (dot) return Number(dot[1]) + Number(dot[2]);
  return 1;
}

/**
 * Decode any audio/video container (or declared raw PCM) to 16 kHz float32.
 * Returns { channels: Float32Array[], duration }. With multichannel=false the
 * channels are downmixed to one.
 */
export function decodeAudio(buffer, opts = {}) {
  return new Promise((resolve, reject) => {
    const args = ['-hide_banner', '-nostdin', ...inputArgs(opts), '-i', 'pipe:0', '-vn', '-f', 'f32le', '-ar', String(SAMPLE_RATE)];
    if (!opts.multichannel) args.push('-ac', '1');
    args.push('pipe:1');
    const ff = spawn(ffmpegPath, args, { stdio: ['pipe', 'pipe', 'pipe'] });
    const out = [];
    let err = '';
    ff.stdout.on('data', (d) => out.push(d));
    ff.stderr.on('data', (d) => (err += d.toString()));
    ff.on('error', reject);
    ff.on('close', (code) => {
      const buf = Buffer.concat(out);
      if (code !== 0 || buf.length === 0) {
        return reject(new HttpError(400, 'Could not decode the audio. Make sure the body is a supported audio or video file, or declare encoding and sample_rate for raw audio.', 'BAD_AUDIO'));
      }
      const interleaved = new Float32Array(buf.buffer, buf.byteOffset, Math.floor(buf.length / 4));
      const n = opts.multichannel ? (opts.encoding ? Number(opts.channels || 1) : parseChannels(err)) : 1;
      const frames = Math.floor(interleaved.length / n);
      const channels = Array.from({ length: n }, () => new Float32Array(frames));
      for (let i = 0; i < frames; i++) for (let c = 0; c < n; c++) channels[c][i] = interleaved[i * n + c];
      resolve({ channels, duration: frames / SAMPLE_RATE });
    });
    ff.stdin.on('error', () => {});
    ff.stdin.end(buffer);
  });
}

/** Long-lived decoder for streaming containerized audio (webm/ogg/mp3...) into 16 kHz float32 chunks. */
export function createStreamDecoder(opts, onPcm) {
  const args = ['-hide_banner', '-nostdin', '-loglevel', 'error', ...inputArgs(opts), '-i', 'pipe:0', '-vn', '-f', 'f32le', '-ac', '1', '-ar', String(SAMPLE_RATE), '-flush_packets', '1', 'pipe:1'];
  const ff = spawn(ffmpegPath, args, { stdio: ['pipe', 'pipe', 'ignore'] });
  let rest = Buffer.alloc(0);
  ff.stdout.on('data', (d) => {
    const buf = rest.length ? Buffer.concat([rest, d]) : d;
    const usable = buf.length - (buf.length % 4);
    rest = buf.subarray(usable);
    if (usable) onPcm(new Float32Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + usable)));
  });
  ff.stdin.on('error', () => {});
  return {
    write: (chunk) => ff.stdin.writable && ff.stdin.write(chunk),
    end: () => new Promise((r) => { ff.on('close', r); ff.stdin.end(); }),
    kill: () => ff.kill('SIGKILL'),
  };
}

/** Converts raw linear16 frames at the stream's sample rate to 16 kHz float32 without ffmpeg. */
export function createPcmResampler(sampleRate, encoding = 'linear16') {
  const ratio = sampleRate / SAMPLE_RATE;
  if (!(ratio > 0)) throw new HttpError(400, 'sample_rate must be a positive number.'); // otherwise the loop below never ends
  let pos = 0;
  let carry = Buffer.alloc(0);
  return (chunk) => {
    const buf = carry.length ? Buffer.concat([carry, chunk]) : chunk;
    const bytes = encoding === 'linear32' || encoding === 'pcm_f32le' ? 4 : 2;
    const usable = buf.length - (buf.length % bytes);
    carry = buf.subarray(usable);
    const n = usable / bytes;
    const src = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      if (encoding === 'pcm_f32le') src[i] = buf.readFloatLE(i * 4);
      else if (bytes === 4) src[i] = buf.readInt32LE(i * 4) / 2147483648;
      else src[i] = buf.readInt16LE(i * 2) / 32768;
    }
    if (ratio === 1) return src;
    const out = [];
    while (pos < n) {
      const i = Math.floor(pos);
      const f = pos - i;
      out.push(i + 1 < n ? src[i] * (1 - f) + src[i + 1] * f : src[i]);
      pos += ratio;
    }
    pos -= n;
    return Float32Array.from(out);
  };
}

export function resample(src, from, to) {
  if (from === to) return src;
  const ratio = from / to;
  const out = new Float32Array(Math.floor(src.length / ratio));
  for (let i = 0; i < out.length; i++) {
    const p = i * ratio;
    const j = Math.floor(p);
    const f = p - j;
    out[i] = j + 1 < src.length ? src[j] * (1 - f) + src[j + 1] * f : src[j];
  }
  return out;
}

export function floatToInt16(samples) {
  const out = Buffer.alloc(samples.length * 2);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    out.writeInt16LE(Math.round(s < 0 ? s * 32768 : s * 32767), i * 2);
  }
  return out;
}

export function wavHeader(dataBytes, sampleRate, channels = 1, bits = 16) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0);
  h.writeUInt32LE(36 + dataBytes, 4);
  h.write('WAVE', 8);
  h.write('fmt ', 12);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(channels, 22);
  h.writeUInt32LE(sampleRate, 24);
  h.writeUInt32LE((sampleRate * channels * bits) / 8, 28);
  h.writeUInt16LE((channels * bits) / 8, 32);
  h.writeUInt16LE(bits, 34);
  h.write('data', 36);
  h.writeUInt32LE(dataBytes, 40);
  return h;
}

export const OUTPUT_ENCODINGS = {
  linear16: { mime: 'audio/wav', containers: ['wav', 'none'], defaultContainer: 'wav' },
  mulaw: { mime: 'audio/wav', containers: ['wav', 'none'], defaultContainer: 'wav' },
  alaw: { mime: 'audio/wav', containers: ['wav', 'none'], defaultContainer: 'wav' },
  mp3: { mime: 'audio/mpeg', containers: ['none'] },
  opus: { mime: 'audio/ogg', containers: ['ogg'], defaultContainer: 'ogg' },
  flac: { mime: 'audio/flac', containers: ['none'] },
  aac: { mime: 'audio/aac', containers: ['none'] },
};

/** Encode float32 PCM to the requested output encoding/container. */
export function encodeAudio(samples, inRate, { encoding = 'mp3', container, sample_rate, bit_rate } = {}) {
  const spec = OUTPUT_ENCODINGS[encoding];
  if (!spec) throw new HttpError(400, `Unsupported encoding "${encoding}". Use one of: ${Object.keys(OUTPUT_ENCODINGS).join(', ')}.`);
  const outRate = parseOutputRate(sample_rate) || (encoding === 'mulaw' || encoding === 'alaw' ? 8000 : inRate);
  const ctr = container || spec.defaultContainer || 'none';

  if (encoding === 'linear16') {
    const pcm = floatToInt16(resample(samples, inRate, outRate));
    const body = ctr === 'wav' ? Buffer.concat([wavHeader(pcm.length, outRate), pcm]) : pcm;
    return Promise.resolve({ body, mime: ctr === 'wav' ? 'audio/wav' : 'audio/l16', sampleRate: outRate });
  }

  const fmtArgs = {
    mulaw: ctr === 'wav' ? ['-c:a', 'pcm_mulaw', '-f', 'wav'] : ['-f', 'mulaw'],
    alaw: ctr === 'wav' ? ['-c:a', 'pcm_alaw', '-f', 'wav'] : ['-f', 'alaw'],
    mp3: ['-c:a', 'libmp3lame', '-b:a', `${Math.round((Number(bit_rate) || 48000) / 1000)}k`, '-f', 'mp3'],
    opus: ['-c:a', 'libopus', '-b:a', `${Math.round((Number(bit_rate) || 32000) / 1000)}k`, '-f', 'ogg'],
    flac: ['-c:a', 'flac', '-f', 'flac'],
    aac: ['-c:a', 'aac', '-b:a', `${Math.round((Number(bit_rate) || 48000) / 1000)}k`, '-f', 'adts'],
  }[encoding];
  const finalRate = encoding === 'opus' ? [8000, 12000, 16000, 24000, 48000].includes(outRate) ? outRate : 48000 : outRate;
  return new Promise((resolve, reject) => {
    const ff = spawn(ffmpegPath, ['-hide_banner', '-loglevel', 'error', '-f', 'f32le', '-ar', String(inRate), '-ac', '1', '-i', 'pipe:0', '-ar', String(finalRate), ...fmtArgs, 'pipe:1']);
    const out = [];
    let err = '';
    ff.stdout.on('data', (d) => out.push(d));
    ff.stderr.on('data', (d) => (err += d));
    ff.on('error', reject);
    ff.on('close', (code) => (code === 0 ? resolve({ body: Buffer.concat(out), mime: ctr === 'wav' ? 'audio/wav' : spec.mime, sampleRate: finalRate }) : reject(new Error(`ffmpeg encode failed: ${err}`))));
    ff.stdin.end(Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength));
  });
}

/** Frame-level RMS energy, used by the VAD and silence-aware chunking. */
export function frameEnergies(samples, frame = 320) {
  const n = Math.floor(samples.length / frame);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let j = i * frame; j < (i + 1) * frame; j++) s += samples[j] * samples[j];
    out[i] = Math.sqrt(s / frame);
  }
  return out;
}

/**
 * Split long audio into ≤maxSec chunks, cutting at the quietest point near the
 * limit so words are not split. Returns [{ start, end }] in samples.
 */
export function splitOnSilence(samples, maxSec = 28) {
  const max = maxSec * SAMPLE_RATE;
  if (samples.length <= max) return [{ start: 0, end: samples.length }];
  const frame = 320;
  const energy = frameEnergies(samples, frame);
  const chunks = [];
  let start = 0;
  while (samples.length - start > max) {
    const lo = Math.floor((start + max * 0.6) / frame);
    const hi = Math.floor((start + max) / frame);
    let best = hi;
    let bestE = Infinity;
    for (let i = lo; i < hi; i++) {
      // average energy over a 200ms window centered on i
      let e = 0;
      for (let k = -5; k <= 5; k++) e += energy[Math.min(energy.length - 1, Math.max(0, i + k))];
      if (e < bestE) { bestE = e; best = i; }
    }
    const cut = best * frame;
    chunks.push({ start, end: cut });
    start = cut;
  }
  chunks.push({ start, end: samples.length });
  return chunks;
}
