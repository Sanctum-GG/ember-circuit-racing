// audio.js — every sound is synthesized with WebAudio: no audio files, no
// network. Engine hum follows speed, plus coin, crash, countdown and fanfare.
'use strict';

export class SoundBank {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.engineOsc = null;
    this.engineGain = null;
    this.engineFilter = null;
  }

  // Must be called from a user gesture (the Start button) so the browser
  // allows audio.
  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.engineOsc = this.ctx.createOscillator();
    this.engineOsc.type = 'sawtooth';
    this.engineOsc.frequency.value = 60;
    this.engineFilter = this.ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 500;
    this.engineGain = this.ctx.createGain();
    this.engineGain.gain.value = 0;
    this.engineOsc.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain);
    this.engineGain.connect(this.ctx.destination);
    this.engineOsc.start();
  }

  setMuted(m) {
    this.muted = m;
    if (this.engineGain) this.engineGain.gain.value = 0;
  }

  // Continuous engine note: pitch and loudness follow speed and throttle.
  engine(speedKmh, throttle, racing) {
    if (!this.ctx || this.muted || !this.engineGain) return;
    const target = racing ? 0.05 + Math.min(0.11, speedKmh / 2600) + (throttle ? 0.02 : 0) : 0;
    this.engineGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.08);
    this.engineOsc.frequency.setTargetAtTime(55 + speedKmh * 0.9, this.ctx.currentTime, 0.06);
    this.engineFilter.frequency.setTargetAtTime(400 + speedKmh * 6, this.ctx.currentTime, 0.1);
  }

  _tone(freq, dur, type, vol, when = 0, slideTo = 0) {
    if (!this.ctx || this.muted) return;
    const t0 = this.ctx.currentTime + when;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    gain.gain.setValueAtTime(vol, t0);
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  _noise(dur, vol, freq) {
    if (!this.ctx || this.muted) return;
    const t0 = this.ctx.currentTime;
    const len = Math.floor(this.ctx.sampleRate * dur);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = freq;
    const gain = this.ctx.createGain();
    gain.gain.value = vol;
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    src.start(t0);
  }

  coin() { this._tone(1320, 0.12, 'sine', 0.16, 0, 1760); }
  boost() { this._tone(300, 0.4, 'sawtooth', 0.12, 0, 900); }
  crash() { this._noise(0.25, 0.3, 900); this._tone(90, 0.25, 'square', 0.12, 0, 50); }
  beep(final) { this._tone(final ? 880 : 440, final ? 0.5 : 0.18, 'square', 0.16); }
  lap() { this._tone(660, 0.12, 'sine', 0.16); this._tone(990, 0.18, 'sine', 0.16, 0.12); }
  fanfare() {
    const notes = [523, 659, 784, 1047, 784, 1047];
    notes.forEach((f, i) => this._tone(f, 0.28, 'triangle', 0.18, i * 0.14));
  }
}
