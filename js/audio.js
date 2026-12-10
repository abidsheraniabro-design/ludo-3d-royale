// Procedural Web Audio API sound effects (zero external assets, instant response)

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

  _tone(freq, duration, type = 'sine', startTimeOffset = 0, gainVal = 0.14, freqEnd = null) {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const t0 = ctx.currentTime + startTimeOffset;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (freqEnd !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t0 + duration);
    }
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(gainVal, t0 + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + duration + 0.02);
  }

  playClick() {
    this._tone(620, 0.055, 'triangle', 0, 0.07, 480);
  }

  playDiceRoll() {
    const clacks = [0, 0.06, 0.13, 0.21, 0.30, 0.40];
    clacks.forEach((offset, i) => {
      const f = 260 + ((i * 73) % 140);
      this._tone(f, 0.045, 'square', offset, 0.05 - i * 0.005, f * 0.65);
    });
  }

  playHop(stepIdx = 0) {
    const base = 360 + Math.min(stepIdx, 6) * 32;
    this._tone(base, 0.085, 'sine', 0, 0.12, base * 1.35);
  }

  playOpenToken() {
    this._tone(440, 0.11, 'triangle', 0, 0.14, 587);
    this._tone(659, 0.16, 'triangle', 0.08, 0.14, 880);
  }

  // Sad "aww" descending tone for victim 😭
  playSadAww() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    // Two-syllable descending "awww" bend + muted minor resolve
    this._tone(392, 0.24, 'triangle', 0, 0.15, 311);
    this._tone(311, 0.48, 'sawtooth', 0.20, 0.08, 196);
    this._tone(233, 0.45, 'sine', 0.22, 0.12, 164);
  }

  // Cool "swag" chime for capturer 😎
  playSwagChime() {
    const notes = [523.25, 659.25, 783.99, 987.77, 1174.66]; // Cmaj9 swag shimmer
    notes.forEach((n, idx) => {
      this._tone(n, 0.22, idx % 2 === 0 ? 'triangle' : 'sine', idx * 0.06, 0.13);
    });
    // Funky bass punch underneath
    this._tone(130.81, 0.26, 'triangle', 0, 0.16, 196);
  }

  playThreeSixes() {
    this._tone(330, 0.14, 'sawtooth', 0, 0.09, 260);
    this._tone(240, 0.24, 'sawtooth', 0.14, 0.09, 150);
  }

  playHomeFinish() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, i) => {
      this._tone(n, 0.24, 'triangle', i * 0.075, 0.14);
    });
  }

  playVictory() {
    const chord = [523.25, 659.25, 783.99, 1046.5, 1318.5, 1567.98];
    chord.forEach((n, i) => {
      this._tone(n, 0.45, 'triangle', i * 0.08, 0.14);
    });
  }
}
