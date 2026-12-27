import { resample, floatToInt16 } from '../engines/audio.js';

export const sendJson = (ws, obj) => {
  if (ws.readyState === 1) ws.send(JSON.stringify(obj));
};

export const sendError = (ws, description, variant = 'Error', code = 'INTERNAL_SERVER_ERROR') =>
  sendJson(ws, { type: 'Error', description, message: description, variant, err_code: code });

function linearToMuLaw(sample) {
  const BIAS = 0x84;
  const CLIP = 32635;
  let s = Math.max(-32768, Math.min(32767, Math.round(sample * 32767)));
  const sign = s < 0 ? 0x80 : 0;
  if (sign) s = -s;
  if (s > CLIP) s = CLIP;
  s += BIAS;
  let exponent = 7;
  for (let mask = 0x4000; (s & mask) === 0 && exponent > 0; exponent--, mask >>= 1);
  const mantissa = (s >> (exponent + 3)) & 0x0f;
  return ~(sign | (exponent << 4) | mantissa) & 0xff;
}

function linearToALaw(sample) {
  let s = Math.max(-32768, Math.min(32767, Math.round(sample * 32767)));
  const sign = s >= 0 ? 0xd5 : 0x55;
  if (s < 0) s = -s - 1;
  s >>= 3;
  let exponent = 0;
  if (s > 0x1f) { exponent = 1; while (s > 0x3f && exponent < 7) { s >>= 1; exponent++; } }
  const mantissa = exponent ? (s >> 1) & 0x0f : (s >> 1) & 0x0f;
  return ((exponent << 4) | mantissa) ^ sign;
}

/** Convert TTS output to the client's requested raw encoding and rate. */
export function encodeRaw(samples, fromRate, { encoding = 'linear16', sample_rate } = {}) {
  const rate = Number(sample_rate) || (encoding === 'mulaw' || encoding === 'alaw' ? 8000 : fromRate);
  const pcm = resample(samples, fromRate, rate);
  if (encoding === 'mulaw') return Buffer.from(Uint8Array.from(pcm, linearToMuLaw));
  if (encoding === 'alaw') return Buffer.from(Uint8Array.from(pcm, linearToALaw));
  return floatToInt16(pcm);
}

export const RAW_OUTPUT = ['linear16', 'mulaw', 'alaw'];

/** Text cleanup before speaking: drop markdown and symbols TTS would read aloud. */
export function speakable(text) {
  return text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\*\*|__|[*_#>]/g, '')
    .replace(/\[(.*?)\]\((.*?)\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}
