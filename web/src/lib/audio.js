// Browser audio helpers: microphone capture as 16 kHz linear16 and gapless PCM playback.

const WORKLET = `
class Capture extends AudioWorkletProcessor {
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch) this.port.postMessage(ch.slice(0));
    return true;
  }
}
registerProcessor('cg-capture', Capture);
`;

/**
 * Start the microphone. Calls onChunk(ArrayBuffer of Int16 @ targetRate) every ~100ms
 * and onLevel(0..1) for meters. Returns { stop }.
 */
export async function startMic({ onChunk, onLevel, targetRate = 16000 }) {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  });
  const ctx = new AudioContext();
  const url = URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' }));
  await ctx.audioWorklet.addModule(url);
  URL.revokeObjectURL(url);
  const source = ctx.createMediaStreamSource(stream);
  const node = new AudioWorkletNode(ctx, 'cg-capture');
  const ratio = ctx.sampleRate / targetRate;
  let pending = [];
  let pendingLen = 0;
  let pos = 0;
  let lastSample = 0;
  const flushEvery = Math.round(targetRate / 10);

  node.port.onmessage = ({ data }) => {
    let peak = 0;
    for (let i = 0; i < data.length; i++) peak = Math.max(peak, Math.abs(data[i]));
    onLevel?.(Math.min(1, peak * 1.6));
    // Linear-interpolating downsampler that keeps fractional position between
    // blocks; index -1 is the previous block's last sample.
    const out = [];
    while (pos < data.length - 1) {
      const i = Math.floor(pos);
      const f = pos - i;
      out.push((i < 0 ? lastSample : data[i]) * (1 - f) + data[i + 1] * f);
      pos += ratio;
    }
    pos -= data.length;
    lastSample = data[data.length - 1];
    pending.push(Float32Array.from(out));
    pendingLen += out.length;
    if (pendingLen >= flushEvery) {
      const pcm = new Int16Array(pendingLen);
      let o = 0;
      for (const chunk of pending) for (const s of chunk) pcm[o++] = Math.max(-32768, Math.min(32767, Math.round(s * 32767)));
      pending = [];
      pendingLen = 0;
      onChunk(pcm.buffer);
    }
  };
  source.connect(node);
  // Worklet must be pulled by the graph; route through a muted gain so nothing is heard.
  const mute = ctx.createGain();
  mute.gain.value = 0;
  node.connect(mute).connect(ctx.destination);

  return {
    stop() {
      node.port.onmessage = null;
      stream.getTracks().forEach((t) => t.stop());
      ctx.close();
    },
  };
}

/** Plays streamed linear16 PCM chunks back-to-back. */
export class PcmPlayer {
  constructor(sampleRate = 24000) {
    this.sampleRate = sampleRate;
    this.ctx = new AudioContext();
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 256;
    this.analyser.connect(this.ctx.destination);
    this.nextTime = 0;
    this.sources = new Set();
    this.onIdle = null;
  }

  play(arrayBuffer) {
    if (this.ctx.state === 'suspended') this.ctx.resume();
    const int16 = new Int16Array(arrayBuffer);
    if (!int16.length) return;
    const buf = this.ctx.createBuffer(1, int16.length, this.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < int16.length; i++) ch[i] = int16[i] / 32768;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.connect(this.analyser);
    const start = Math.max(this.ctx.currentTime + 0.02, this.nextTime);
    src.start(start);
    this.nextTime = start + buf.duration;
    this.sources.add(src);
    src.onended = () => {
      this.sources.delete(src);
      if (!this.sources.size) this.onIdle?.();
    };
  }

  get playing() {
    return this.sources.size > 0;
  }

  /** Stop immediately (barge-in). */
  clear() {
    for (const s of this.sources) { try { s.stop(); } catch { /* already stopped */ } }
    this.sources.clear();
    this.nextTime = 0;
  }

  level() {
    const data = new Uint8Array(this.analyser.frequencyBinCount);
    this.analyser.getByteTimeDomainData(data);
    let peak = 0;
    for (const v of data) peak = Math.max(peak, Math.abs(v - 128));
    return peak / 128;
  }

  close() {
    this.clear();
    this.ctx.close();
  }
}

/** Decode any browser-playable file and re-encode as 16 kHz mono linear16 for streaming demos. */
export async function fileToPcm16(blob, rate = 16000) {
  const ctx = new OfflineAudioContext(1, 1, rate);
  const decoded = await ctx.decodeAudioData(await blob.arrayBuffer());
  const off = new OfflineAudioContext(1, Math.ceil(decoded.duration * rate), rate);
  const src = off.createBufferSource();
  src.buffer = decoded;
  src.connect(off.destination);
  src.start();
  const rendered = await off.startRendering();
  const f = rendered.getChannelData(0);
  const pcm = new Int16Array(f.length);
  for (let i = 0; i < f.length; i++) pcm[i] = Math.max(-32768, Math.min(32767, Math.round(f[i] * 32767)));
  return pcm.buffer;
}

/** Record from the mic into a Blob (for pre-recorded transcription). */
export async function recordClip() {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const rec = new MediaRecorder(stream);
  const parts = [];
  rec.ondataavailable = (e) => e.data.size && parts.push(e.data);
  rec.start();
  return {
    stop: () => new Promise((resolve) => {
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        resolve(new Blob(parts, { type: rec.mimeType || 'audio/webm' }));
      };
      rec.stop();
    }),
  };
}
