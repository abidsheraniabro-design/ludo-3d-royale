// Cute & Ludo King-style synthesized sound effects via Web Audio API (100% offline)

export class SoundManager {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.diceAudio = null;
    this.sixAudio = null;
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
    if (this.muted && this.diceAudio) this.diceAudio.pause();
    if (this.muted && this.sixAudio) this.sixAudio.pause();
  }

  toggleMute() {
    this.setMuted(!this.muted);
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
    gain.gain.linearRampToValueAtTime(gainVal, t0 + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + duration + 0.02);
  }

  _noiseBurst(offset = 0, duration = 0.03, filterFreq = 1600, q = 1.6, gainVal = 0.12) {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const sampleCount = Math.max(1, Math.floor(ctx.sampleRate * duration));
    const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < sampleCount; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (sampleCount * 0.42));
    }

    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = filterFreq;
    filter.Q.value = q;

    const gain = ctx.createGain();
    gain.gain.value = gainVal;

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(ctx.currentTime + offset);
  }

  playClick() {
    this._tone(720, 0.045, 'triangle', 0, 0.08, 520);
  }

  // Dice roll sample (Ludo King style) with a synthesized fallback
  playDiceRoll() {
    if (this.muted) return;
    if (this._playDiceSample()) return;
    this._playDiceRollSynth();
  }

  _playDiceSample() {
    try {
      if (!this.diceAudio) {
        this.diceAudio = new window.Audio('./assets/dice-roll.mp3');
        this.diceAudio.preload = 'auto';
        this.diceAudio.volume = 0.72;
      }
      this.diceAudio.currentTime = 0;
      const playback = this.diceAudio.play();
      if (playback && playback.catch) {
        playback.catch(() => this._playDiceRollSynth());
      }
      return true;
    } catch {
      return false;
    }
  }

  // Fallback wooden dice roll: cup shake, rapid clacks, final settle
  _playDiceRollSynth() {
    const ctx = this._ensureContext();
    if (!ctx) return;

    // Cup / hand shake air (soft filtered noise bed)
    this._noiseBurst(0.005, 0.24, 1050, 0.75, 0.04);
    this._noiseBurst(0.18, 0.2, 1350, 0.8, 0.034);

    // Rapid wooden clacks with slight pitch and timing variation
    const clacks = [
      [0.0, 3150, 0.105],
      [0.046, 2550, 0.125],
      [0.084, 3950, 0.098],
      [0.129, 2980, 0.118],
      [0.168, 4320, 0.086],
      [0.212, 2720, 0.108],
      [0.252, 3680, 0.094],
      [0.297, 2380, 0.102],
      [0.339, 4080, 0.08],
      [0.386, 2880, 0.09],
      [0.431, 3450, 0.072],
    ];
    clacks.forEach(([off, pitch, vol], i) => {
      this._noiseBurst(off, 0.022 + (i % 2) * 0.004, pitch, 2.6, vol);
      this._tone(315 - i * 9 + (i % 3) * 24, 0.028, 'triangle', off, 0.036, 150);
    });

    // Dice settling on the board: two soft wooden bounces
    this._noiseBurst(0.49, 0.048, 1550, 1.5, 0.105);
    this._tone(205, 0.075, 'triangle', 0.49, 0.095, 125);
    this._noiseBurst(0.552, 0.03, 2250, 1.8, 0.052);
    this._tone(168, 0.045, 'triangle', 0.552, 0.055, 118);
  }

  // 6 rolled — play the selected meme sound (with synthesized fallback)
  playSixMeme() {
    if (this.muted) return;
    if (this._playSixSample()) return;
    this._playSixMemeSynth();
  }

  _playSixSample() {
    try {
      if (!this.sixAudio) {
        this.sixAudio = new window.Audio('./assets/six-roll.mp3');
        this.sixAudio.preload = 'auto';
        this.sixAudio.volume = 0.9;
      }
      this.sixAudio.currentTime = 0;
      const playback = this.sixAudio.play();
      if (playback && playback.catch) {
        playback.catch(() => this._playSixMemeSynth());
      }
      return true;
    } catch {
      return false;
    }
  }

  // Fallback meme moment: "Abhi maza aayega na bhidu!"
  _playSixMemeSynth() {
    // Playful ta-da fanfare
    const notes = [392, 523.25, 659.25, 783.99];
    notes.forEach((f, i) => {
      this._tone(f, 0.1, 'square', i * 0.085, 0.085);
      this._tone(f / 2, 0.1, 'triangle', i * 0.085, 0.05);
    });
    this._tone(1046.5, 0.26, 'square', 0.36, 0.1);
    this._noiseBurst(0.36, 0.12, 5200, 0.9, 0.055);

    // Speak the meme line with a Hindi voice when the device supports it
    try {
      if (!('speechSynthesis' in window)) return;
      const utter = new SpeechSynthesisUtterance('Abhi maza aayega na bhidu!');
      utter.lang = 'hi-IN';
      utter.rate = 1.05;
      utter.pitch = 0.85;
      utter.volume = 0.95;
      const voices = window.speechSynthesis.getVoices?.() || [];
      const hindi =
        voices.find((v) => /hi[-_]?IN/i.test(v.lang)) || voices.find((v) => /^hi/i.test(v.lang));
      if (hindi) {
        utter.voice = hindi;
        utter.text = 'अभी मज़ा आएगा ना भिडू!';
      }
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(utter);
    } catch {
      // TTS unavailable — fanfare still plays
    }
  }

  // Soft cute "boing / tap" as the baby token hops
  playHop(stepIdx = 0) {
    const base = 440 + Math.min(stepIdx, 5) * 26;
    this._tone(base, 0.085, 'sine', 0, 0.13, base * 1.52);
    this._noiseBurst(0, 0.014, 950, 1.4, 0.035);
  }

  // Cute pop chime when a baby token comes out on 6
  playOpenToken() {
    this._tone(523.25, 0.09, 'sine', 0, 0.14, 698.46);
    this._tone(783.99, 0.15, 'triangle', 0.07, 0.13, 1046.5);
  }

  playSafeStar() {
    this._tone(880, 0.1, 'sine', 0, 0.085);
    this._tone(1174.66, 0.14, 'sine', 0.06, 0.085);
  }

  // Soft, light cute baby crying sound ("halka sa baby ka rona")
  playBabyCry() {
    const ctx = this._ensureContext();
    if (!ctx) return;

    const cries = [
      { offset: 0.02, fStart: 780, fMid: 920, fEnd: 560, dur: 0.28 },
      { offset: 0.33, fStart: 740, fMid: 860, fEnd: 510, dur: 0.34 },
      { offset: 0.71, fStart: 670, fMid: 730, fEnd: 450, dur: 0.30 },
    ];

    for (const c of cries) {
      const t0 = ctx.currentTime + c.offset;
      const osc = ctx.createOscillator();
      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();

      osc.type = 'triangle';
      osc.frequency.setValueAtTime(c.fStart, t0);
      osc.frequency.linearRampToValueAtTime(c.fMid, t0 + c.dur * 0.32);
      osc.frequency.exponentialRampToValueAtTime(c.fEnd, t0 + c.dur);

      // Gentle vibrato for cute baby sob
      lfo.type = 'sine';
      lfo.frequency.value = 13;
      lfoGain.gain.value = 18;
      lfo.connect(lfoGain);
      lfoGain.connect(osc.frequency);

      // Soft rounded lowpass so it's warm and gentle, never harsh
      filter.type = 'lowpass';
      filter.frequency.value = 1550;

      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.linearRampToValueAtTime(0.085, t0 + 0.045);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + c.dur);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);

      lfo.start(t0);
      osc.start(t0);
      lfo.stop(t0 + c.dur + 0.02);
      osc.stop(t0 + c.dur + 0.02);
    }
  }

  // Cool "swag" chime for 😎 (25s glasses reaction)
  playSwagChime() {
    const notes = [523.25, 659.25, 783.99, 987.77, 1174.66];
    notes.forEach((n, idx) => {
      this._tone(n, 0.2, idx % 2 === 0 ? 'triangle' : 'sine', idx * 0.055, 0.11);
    });
    this._tone(130.81, 0.22, 'triangle', 0, 0.14, 196);
  }

  playHomeFinish() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, i) => {
      this._tone(n, 0.22, 'triangle', i * 0.07, 0.14);
    });
  }

  playTick() {
    this._tone(960, 0.03, 'square', 0, 0.035, 700);
  }

  // Loud Clapping (Talia) & Cheering fanfare for podium winners
  playApplauseAndCheer() {
    const ctx = this._ensureContext();
    if (!ctx) return;

    // Bright fanfare chord
    const fanfare = [523.25, 659.25, 783.99, 1046.5, 1318.5];
    fanfare.forEach((n, i) => {
      this._tone(n, 0.42, 'triangle', i * 0.065, 0.12);
    });

    // Dense applause claps (Talia) across ~1.8 seconds
    for (let i = 0; i < 24; i++) {
      const off = 0.04 + i * 0.072 + Math.random() * 0.03;
      const freq = 1100 + Math.random() * 1400;
      const vol = 0.12 + Math.random() * 0.08;
      this._noiseBurst(off, 0.045, freq, 1.1, vol);
    }

    // Crowd cheer swell (warm filtered noise + rising whoop)
    this._noiseBurst(0.1, 1.35, 900, 0.7, 0.11);
    this._tone(587.33, 0.45, 'sine', 0.15, 0.08, 880);
    this._tone(783.99, 0.45, 'sine', 0.35, 0.07, 1046.5);
  }

  // Soft, encouraging clapping sound for Last place ("BEST OF LUCK BUDDY, NEXT TIME")
  playSoftApplause() {
    for (let i = 0; i < 10; i++) {
      const off = 0.05 + i * 0.11 + Math.random() * 0.03;
      const freq = 1000 + Math.random() * 700;
      this._noiseBurst(off, 0.038, freq, 1.3, 0.065);
    }
    this._tone(392, 0.22, 'sine', 0.05, 0.07, 440);
    this._tone(493.88, 0.28, 'sine', 0.22, 0.07, 523.25);
  }
}
