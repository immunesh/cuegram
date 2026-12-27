import { SAMPLE_RATE } from './audio.js';

/**
 * Energy-based voice activity detector with an adaptive noise floor.
 * Feed 16 kHz float32 audio; it emits speech start / end events.
 */
export class Vad {
  constructor({ endpointingMs = 600, minSpeechMs = 120, threshold = 0.012, ratio = 3 } = {}) {
    this.frame = SAMPLE_RATE / 50; // 20 ms
    this.endFrames = Math.max(1, Math.round(endpointingMs / 20));
    this.startFrames = Math.max(1, Math.round(minSpeechMs / 20));
    this.minThreshold = threshold;
    this.ratio = ratio;
    this.noise = 0.004;
    this.speaking = false;
    this.voiced = 0;
    this.silent = 0;
    this.carry = new Float32Array(0);
    this.time = 0; // seconds of audio processed
    this.gate = 1; // raise to make barge-in harder while the agent is talking
  }

  /** Returns a list of events: { type: 'start' | 'end', time }. */
  push(samples) {
    const buf = new Float32Array(this.carry.length + samples.length);
    buf.set(this.carry);
    buf.set(samples, this.carry.length);
    const events = [];
    let i = 0;
    for (; i + this.frame <= buf.length; i += this.frame) {
      let s = 0;
      for (let j = i; j < i + this.frame; j++) s += buf[j] * buf[j];
      const rms = Math.sqrt(s / this.frame);
      const thr = Math.max(this.minThreshold, this.noise * this.ratio) * this.gate;
      const voiced = rms > thr;
      this.time += this.frame / SAMPLE_RATE;
      if (!this.speaking) {
        // Track background noise only while nobody is talking.
        if (!voiced) this.noise = this.noise * 0.95 + rms * 0.05;
        this.voiced = voiced ? this.voiced + 1 : 0;
        if (this.voiced >= this.startFrames) {
          this.speaking = true;
          this.silent = 0;
          events.push({ type: 'start', time: this.time - (this.voiced * this.frame) / SAMPLE_RATE });
        }
      } else {
        this.silent = voiced ? 0 : this.silent + 1;
        if (this.silent >= this.endFrames) {
          this.speaking = false;
          this.voiced = 0;
          events.push({ type: 'end', time: this.time - (this.silent * this.frame) / SAMPLE_RATE });
        }
      }
    }
    this.carry = buf.slice(i);
    return events;
  }
}
