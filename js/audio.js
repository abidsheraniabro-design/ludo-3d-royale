// Ludo King-style synthesized sound effects via Web Audio API (100% offline, crisp & zero latency)

export class SoundManager {
  constructor() {
    this.ctx = null;
    this.muted = false;
  }

  _ensureContext() {
    if (this.muted) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
  }

  toggleMute() {
    this.muted = !this.muted;
    return this.muted;
  }

  _tone(freq, duration, type = 'sine', offset = 0, gainVal = 0.14, freqEnd = null) {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const t0 = ctx.currentTime + offset;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (freqEnd !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t0 + duration);
    }
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(gainVal, t0 + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + duration + 0.02);
  }

  _noiseClick(offset = 0, duration = 0.025, filterFreq = 1800, gainVal = 0.12) {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const sampleCount = Math.max(1, Math.floor(ctx.sampleRate * duration));
    const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < sampleCount; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (sampleCount * 0.4));
    }

    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = filterFreq;
    filter.Q.value = 1.8;

    const gain = ctx.createGain();
    gain.gain.value = gainVal;

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(ctx.currentTime + offset);
  }

  playClick() {
    this._tone(740, 0.045, 'triangle', 0, 0.08, 520);
  }

  // Ludo King dice rattle: rapid cup-shake clicks + crisp landing pop
  playDiceRoll() {
    const rattleOffsets = [0, 0.048, 0.095, 0.145, 0.198, 0.255, 0.315, 0.38];
    rattleOffsets.forEach((off, i) => {
      const pitch = 1400 + ((i * 290) % 900);
      this._noiseClick(off, 0.026, pitch, 0.13 - i * 0.008);
      this._tone(320 + (i % 3) * 55, 0.028, 'triangle', off, 0.05, 190);
    });
    // Final landing settle pop
    this._tone(480, 0.06, 'sine', 0.43, 0.11, 290);
  }

  // Classic Ludo King hollow "tok-bloop" token step sound
  playHop(stepIdx = 0) {
    const base = 520 + Math.min(stepIdx, 5) * 28;
    this._tone(base, 0.065, 'sine', 0, 0.14, base * 1.48);
    this._noiseClick(0, 0.015, 1100, 0.045);
  }

  // Token leaves base on rolling 6
  playOpenToken() {
    this._tone(523.25, 0.09, 'triangle', 0, 0.14, 659.25);
    this._tone(783.99, 0.14, 'sine', 0.065, 0.15, 1046.5);
  }

  // Safe star landing chime
  playSafeStar() {
    this._tone(880, 0.1, 'sine', 0, 0.09);
    this._tone(1174.66, 0.15, 'sine', 0.06, 0.09);
  }

  // Capture cut sound + sad "aww" descending tone for victim 😭
  playSadAww() {
    this._noiseClick(0, 0.045, 900, 0.16);
    this._tone(440, 0.18, 'triangle', 0.03, 0.14, 330);
    this._tone(330, 0.44, 'sawtooth', 0.19, 0.075, 196);
    this._tone(246.94, 0.42, 'sine', 0.21, 0.12, 164.81);
  }

  // Cool "swag" chime for capturer 😎 (25s glasses trigger)
  playSwagChime() {
    const notes = [523.25, 659.25, 783.99, 987.77, 1174.66];
    notes.forEach((n, idx) => {
      this._tone(n, 0.2, idx % 2 === 0 ? 'triangle' : 'sine', idx * 0.055, 0.12);
    });
    this._tone(130.81, 0.24, 'triangle', 0, 0.15, 196);
  }

  playThreeSixes() {
    this._tone(330, 0.13, 'sawtooth', 0, 0.09, 240);
    this._tone(235, 0.22, 'sawtooth', 0.13, 0.09, 145);
  }

  playHomeFinish() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, i) => {
      this._tone(n, 0.22, 'triangle', i * 0.07, 0.14);
    });
  }

  playTick() {
    this._tone(980, 0.03, 'square', 0, 0.04, 720);
  }

  playVictory() {
    const chord = [523.25, 659.25, 783.99, 1046.5, 1318.5, 1567.98];
    chord.forEach((n, i) => {
      this._tone(n, 0.44, 'triangle', i * 0.075, 0.14);
    });
  }
}
