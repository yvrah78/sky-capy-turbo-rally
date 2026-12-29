/**
 * v22 procedural arcade racing soundtrack.
 *
 * Fully synthesized (no audio files, zero download, no licensing concerns).
 * Layered arrangement per world theme:
 *   drums (kick, snare/clap, hats, crash, toms), bass (plucky saw + sub),
 *   chord stabs / pads, arpeggio, lead melody with echo, final-lap counter melody.
 * Structure: menu groove -> 1-bar intro fill at GO -> race arrangement with
 * 8-bar A/B sections -> final-lap intensity (extra layers, lift) -> finish sting handled by SFX.
 * Dynamic intensity follows boost, slipstream, position and final lap.
 *
 * Works on any BaseAudioContext, so the same scheduler renders offline samples.
 */
import type { WorldId } from '../shared/worlds.js';

export type MusicSection = 'menu' | 'intro' | 'race' | 'final' | 'finish';

export interface MusicDynamics {
  section: MusicSection;
  /** 0..1 continuous intensity (boost, draft, position). */
  intensity: number;
}

interface Theme {
  bpm: number;
  /** Scale semitone offsets from root. */
  scale: readonly number[];
  rootMidi: number;
  /** Chord roots as scale degrees (index into scale, may exceed length for octaves). */
  progression: readonly (readonly [number, number])[]; // [degree, quality 0=minor 1=major] per bar
  leadA: readonly (number | null)[]; // scale degrees per 8th note, 32 steps (4 bars)
  leadB: readonly (number | null)[];
  wave: OscillatorType;
  bassWave: OscillatorType;
  swing: number;
  hatDensity: 1 | 2;
  padLevel: number;
  bellLead: boolean;
}

const THEMES: Record<WorldId, Theme> = {
  sunset: {
    bpm: 132,
    scale: [0, 2, 4, 5, 7, 9, 11],
    rootMidi: 60,
    progression: [
      [0, 1],
      [4, 1],
      [5, 0],
      [3, 1],
    ],
    leadA: [4, null, 7, 6, 4, null, 2, 4, 5, null, 4, 2, 0, null, 2, null, 4, null, 7, 9, 7, null, 6, 4, 5, 4, 2, null, 4, null, null, null],
    leadB: [7, 9, 11, null, 9, 7, null, 6, 7, null, 4, null, 6, 7, null, null, 9, null, 7, 6, 4, null, 6, 7, 4, 2, 0, 2, 4, null, null, null],
    wave: 'square',
    bassWave: 'sawtooth',
    swing: 0.08,
    hatDensity: 2,
    padLevel: 0.5,
    bellLead: false,
  },
  volcano: {
    bpm: 146,
    scale: [0, 1, 3, 5, 7, 8, 10],
    rootMidi: 57,
    progression: [
      [0, 0],
      [0, 0],
      [1, 1],
      [6, 1],
    ],
    leadA: [0, null, 0, 3, null, 2, null, 1, 0, null, 4, null, 3, null, 2, 1, 0, null, 0, 3, null, 5, null, 4, 3, 2, 1, null, 0, null, null, null],
    leadB: [7, null, 6, 5, null, 4, 3, null, 4, null, 5, null, 3, 2, 1, null, 0, 1, 2, 3, 4, null, 5, 6, 7, null, 6, null, 4, null, 0, null],
    wave: 'sawtooth',
    bassWave: 'sawtooth',
    swing: 0,
    hatDensity: 2,
    padLevel: 0.35,
    bellLead: false,
  },
  neon: {
    bpm: 122,
    scale: [0, 2, 3, 5, 7, 8, 10],
    rootMidi: 58,
    progression: [
      [0, 0],
      [5, 1],
      [2, 1],
      [6, 1],
    ],
    leadA: [7, null, null, 6, 7, null, 9, null, 7, null, 4, null, null, 6, null, null, 2, null, 4, null, 6, 7, null, 9, 11, null, 9, 7, null, null, 6, null],
    leadB: [4, null, 7, null, 11, null, 9, 7, null, 6, null, 4, 2, null, null, null, 7, 9, 11, null, 14, null, 11, 9, 7, null, 6, 4, null, 2, null, null],
    wave: 'sawtooth',
    bassWave: 'sawtooth',
    swing: 0.04,
    hatDensity: 2,
    padLevel: 0.8,
    bellLead: false,
  },
  aurora: {
    bpm: 126,
    scale: [0, 2, 4, 6, 7, 9, 11],
    rootMidi: 62,
    progression: [
      [0, 1],
      [1, 1],
      [5, 0],
      [3, 1],
    ],
    leadA: [0, 2, 4, null, 6, null, 4, 2, 7, null, 6, 4, null, 2, null, null, 4, 6, 7, null, 9, null, 7, 6, 4, null, 2, null, 0, null, null, null],
    leadB: [9, null, 7, 6, 7, null, 9, 11, 9, null, 7, null, 6, 4, null, null, 7, null, 9, 11, 13, null, 11, 9, 7, 6, 4, 2, 0, null, null, null],
    wave: 'triangle',
    bassWave: 'triangle',
    swing: 0.1,
    hatDensity: 1,
    padLevel: 0.9,
    bellLead: true,
  },
  ruins: {
    bpm: 118,
    scale: [0, 1, 4, 5, 7, 8, 11],
    rootMidi: 57,
    progression: [
      [0, 0],
      [3, 0],
      [0, 0],
      [1, 1],
    ],
    leadA: [0, null, 2, 4, null, 5, 4, 2, null, 1, null, 0, null, null, 2, null, 4, null, 5, 7, null, 5, 4, null, 2, 1, 0, null, 1, null, null, null],
    leadB: [7, null, 5, 4, 2, null, 4, 5, 7, null, 8, 7, null, 5, null, null, 4, 2, 1, 0, null, 1, 2, 4, 5, null, 4, 2, 0, null, null, null],
    wave: 'square',
    bassWave: 'triangle',
    swing: 0.14,
    hatDensity: 2,
    padLevel: 0.55,
    bellLead: false,
  },
};

const midiHz = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

export class MusicEngine {
  private readonly ctx: BaseAudioContext;
  readonly output: GainNode;
  private themeId: WorldId = 'sunset';
  private theme: Theme = THEMES.sunset;
  private noiseBuf: AudioBuffer;
  private delay: DelayNode;
  private delayFb: GainNode;
  private musicBus: GainNode;
  private leadBus: GainNode;

  private step = 0; // 16th-note counter
  private nextTime = 0;
  private timer: number | null = null;
  private dyn: MusicDynamics = { section: 'menu', intensity: 0 };
  private pendingSection: MusicSection | null = null;
  private introBarsLeft = 0;
  private running = false;

  constructor(ctx: BaseAudioContext, destination: AudioNode) {
    this.ctx = ctx;
    this.output = ctx.createGain();
    this.output.gain.value = 1;
    this.output.connect(destination);

    this.musicBus = ctx.createGain();
    this.musicBus.gain.value = 0.9;
    // Gentle glue compression on the music bus
    try {
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -16;
      comp.knee.value = 10;
      comp.ratio.value = 3;
      comp.attack.value = 0.004;
      comp.release.value = 0.18;
      this.musicBus.connect(comp);
      comp.connect(this.output);
    } catch {
      this.musicBus.connect(this.output);
    }

    this.leadBus = ctx.createGain();
    this.leadBus.gain.value = 1;
    this.leadBus.connect(this.musicBus);
    this.delay = ctx.createDelay(1.0);
    this.delayFb = ctx.createGain();
    this.delayFb.gain.value = 0.28;
    const delayTone = ctx.createBiquadFilter();
    delayTone.type = 'lowpass';
    delayTone.frequency.value = 3200;
    const delayWet = ctx.createGain();
    delayWet.gain.value = 0.22;
    this.leadBus.connect(this.delay);
    this.delay.connect(delayTone);
    delayTone.connect(this.delayFb);
    this.delayFb.connect(this.delay);
    delayTone.connect(delayWet);
    delayWet.connect(this.musicBus);

    const len = Math.floor(ctx.sampleRate * 1.0);
    this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    let seed = 22222;
    for (let i = 0; i < len; i++) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      d[i] = (seed / 4294967296) * 2 - 1;
    }
  }

  setTheme(id: WorldId): void {
    if (!THEMES[id] || id === this.themeId) return;
    this.themeId = id;
    this.theme = THEMES[id];
    this.step = 0;
  }

  getTheme(): WorldId {
    return this.themeId;
  }

  setDynamics(d: MusicDynamics): void {
    if (d.section !== this.dyn.section) {
      if (d.section === 'race' && (this.dyn.section === 'menu' || this.dyn.section === 'finish')) {
        this.pendingSection = 'intro';
      } else {
        this.pendingSection = d.section;
      }
    }
    this.dyn = { section: d.section, intensity: Math.max(0, Math.min(1, d.intensity)) };
  }

  /** Real-time start: lookahead scheduler driven by a timer. */
  start(): void {
    if (this.running) return;
    this.running = true;
    this.nextTime = this.ctx.currentTime + 0.08;
    this.timer = setInterval(() => this.scheduleAhead(), 25) as unknown as number;
  }

  stop(): void {
    this.running = false;
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
  }

  private stepDur(): number {
    const bpm = this.theme.bpm * (this.dyn.section === 'final' ? 1.04 : 1);
    return 60 / bpm / 4;
  }

  private scheduleAhead(): void {
    if (this.ctx.state !== 'running' && (this.ctx as AudioContext).state !== undefined) {
      // still schedule; nodes will play once resumed
    }
    const horizon = this.ctx.currentTime + 0.14;
    if (this.nextTime < this.ctx.currentTime - 0.5) this.nextTime = this.ctx.currentTime + 0.02;
    while (this.nextTime < horizon) {
      this.scheduleStep(this.step, this.nextTime);
      const dur = this.stepDur();
      const swing = this.step % 2 === 1 ? 0 : this.theme.swing * dur;
      this.nextTime += dur + (this.step % 2 === 0 ? swing : -swing);
      this.step++;
    }
  }

  /** Offline rendering helper: schedule steps covering [0, seconds). */
  renderOffline(seconds: number, timeline: ReadonlyArray<{ at: number; dyn: MusicDynamics }>): void {
    let t = 0.02;
    let step = 0;
    let ti = 0;
    while (t < seconds) {
      while (ti < timeline.length && timeline[ti]!.at <= t) {
        this.setDynamics(timeline[ti]!.dyn);
        ti++;
      }
      this.scheduleStep(step, t);
      const dur = this.stepDur();
      const swing = step % 2 === 0 ? this.theme.swing * dur : -this.theme.swing * dur;
      t += dur + swing;
      step++;
    }
  }

  private scaleMidi(degree: number, octave = 0): number {
    const sc = this.theme.scale;
    const n = sc.length;
    const oct = Math.floor(degree / n) + octave;
    const idx = ((degree % n) + n) % n;
    return this.theme.rootMidi + sc[idx]! + 12 * oct;
  }

  private scheduleStep(step: number, time: number): void {
    // Section changes land on bar boundaries
    if (step % 16 === 0 && this.pendingSection) {
      if (this.pendingSection === 'intro') {
        this.introBarsLeft = 1;
        this.currentSection = 'intro';
      } else {
        this.currentSection = this.pendingSection;
      }
      this.pendingSection = null;
    }
    if (step % 16 === 0 && this.currentSection === 'intro' && this.introBarsLeft <= 0) {
      this.currentSection = 'race';
    }
    const section = this.currentSection;
    const th = this.theme;
    const sd = this.stepDur();
    const bar = Math.floor(step / 16);
    const inBar = step % 16;
    const chord = th.progression[bar % th.progression.length]!;
    const intensity = this.dyn.intensity;
    const finalLap = section === 'final';
    const racing = section === 'race' || section === 'final';
    const beat = sd * 4;

    this.delay.delayTime.setValueAtTime(sd * 3, time);

    if (section === 'intro') {
      // One-bar launch fill: rising snare roll + riser, then crash on the downbeat of the race
      if (inBar % 2 === 0 || inBar >= 8) this.snare(time, 0.18 + inBar * 0.018, inBar >= 12);
      if (inBar === 0) this.riser(time, beat * 4);
      if (inBar === 15) this.introBarsLeft = 0;
      // pulsing bass pedal
      if (inBar % 2 === 0) this.bass(time, midiHz(this.scaleMidi(0, -2)), sd * 1.6, 0.5);
      return;
    }

    if (section === 'finish') {
      // Gentle cooldown groove
      if (inBar === 0 || inBar === 8) this.kick(time, 0.5);
      if (inBar % 4 === 0) this.chordPad(time, chord, beat * 0.95, 0.5);
      return;
    }

    // ---- Drums ----
    const drumsOn = racing || inBar % 8 === 0 || section === 'menu';
    if (drumsOn) {
      if (racing) {
        // four-on-the-floor + extra kick syncopation in final lap
        if (inBar % 4 === 0) this.kick(time, 0.95);
        if (finalLap && (inBar === 10 || inBar === 14)) this.kick(time, 0.6);
        if (th.bassWave === 'sawtooth' && th.swing === 0 && inBar % 4 === 2 && intensity > 0.5) this.kick(time, 0.35);
      } else if (inBar === 0 || inBar === 8) {
        this.kick(time, 0.45);
      }
      if (inBar === 4 || inBar === 12) this.snare(time, racing ? 0.55 : 0.28, th.wave === 'sawtooth');
      const hatEvery = racing && th.hatDensity === 2 ? 1 : 2;
      if (inBar % hatEvery === 0) {
        const open = racing && inBar % 4 === 2;
        this.hat(time, open ? 0.16 : 0.045, (racing ? 0.16 : 0.08) * (inBar % 2 === 0 ? 1 : 0.7) * (1 + intensity * 0.3), open);
      }
      if (racing && (finalLap || intensity > 0.55) && inBar % 2 === 1) this.shaker(time, 0.06);
      if (inBar === 0 && (bar % 4 === 0 || (finalLap && bar % 2 === 0))) this.crash(time, racing ? 0.32 : 0.14);
      // fill at the end of every 8th bar
      if (racing && bar % 8 === 7 && inBar >= 12) this.tom(time, 0.4, 200 - (inBar - 12) * 28);
    }

    // ---- Bass ----
    const bassRoot = this.scaleMidi(chord[0], -2);
    if (racing) {
      // driving 16th bass with octave pops
      const pattern = [0, 0, 12, 0, 0, 12, 0, 7, 0, 0, 12, 0, 10, 0, 7, 12];
      const off = pattern[inBar]!;
      if (!(section === 'race' && bar % 8 >= 6 && inBar % 2 === 1 && intensity < 0.4)) {
        this.bass(time, midiHz(bassRoot + off), sd * 0.85, 0.62);
      }
    } else if (inBar % 4 === 0) {
      this.bass(time, midiHz(bassRoot), sd * 3.2, 0.35);
    }

    // ---- Chords / pads ----
    const third = chord[1] === 1 ? 4 : 3;
    if (inBar === 0) this.chordPad(time, chord, beat * 3.9, th.padLevel * (racing ? 0.8 : 1));
    if (racing && (inBar === 2 || inBar === 6 || inBar === 11 || inBar === 14 || (finalLap && inBar % 2 === 0))) {
      this.stab(time, [this.scaleMidi(chord[0], 0), this.scaleMidi(chord[0]) + third, this.scaleMidi(chord[0]) + 7], sd * 0.9, 0.16 + intensity * 0.06);
    }

    // ---- Arpeggio ----
    if (racing || inBar % 2 === 0) {
      const arpSeq = [0, third, 7, 12, 7, third, 12, 7];
      const note = this.scaleMidi(chord[0], 1) + arpSeq[Math.floor(inBar / (racing ? 1 : 2)) % arpSeq.length]!;
      this.pluck(time, midiHz(note), sd * 0.9, racing ? 0.07 + intensity * 0.03 : 0.05);
    }

    // ---- Lead melody (8th notes) ----
    if (racing && inBar % 2 === 0) {
      const phraseBar = bar % 8;
      const lead = phraseBar < 4 ? th.leadA : th.leadB;
      const idx = ((phraseBar % 4) * 8 + inBar / 2) % 32;
      const deg = lead[idx];
      if (deg !== null && deg !== undefined) {
        // sustain if next 8th is null and within phrase
        let len = sd * 1.6;
        const nxt = lead[(idx + 1) % 32];
        if (nxt === null) len = sd * 3.0;
        this.lead(time, midiHz(this.scaleMidi(deg, finalLap ? 1 : 1)), len, 0.2 + intensity * 0.05);
      }
      if (finalLap) {
        const cdeg = th.leadB[(idx + 4) % 32];
        if (cdeg !== null && cdeg !== undefined && idx % 2 === 0) {
          this.pluck(time, midiHz(this.scaleMidi(cdeg, 2)), sd * 1.2, 0.06);
        }
      }
    }
  }

  private currentSection: MusicSection = 'menu';

  // ---------------------------------------------------------------- instruments
  private env(g: GainNode, t: number, peak: number, attack: number, decay: number): void {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  }

  private kick(t: number, vel: number): void {
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(160, t);
    o.frequency.exponentialRampToValueAtTime(44, t + 0.11);
    this.env(g, t, 0.9 * vel, 0.003, 0.24);
    o.connect(g);
    g.connect(this.musicBus);
    o.start(t);
    o.stop(t + 0.28);
    // click
    this.noiseHit(t, 0.012, 0.18 * vel, 'highpass', 3000);
  }

  private snare(t: number, vel: number, clap: boolean): void {
    this.noiseHit(t, clap ? 0.16 : 0.13, 0.42 * vel, 'bandpass', clap ? 1800 : 2400);
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(210, t);
    o.frequency.exponentialRampToValueAtTime(140, t + 0.08);
    this.env(g, t, 0.32 * vel, 0.002, 0.09);
    o.connect(g);
    g.connect(this.musicBus);
    o.start(t);
    o.stop(t + 0.12);
  }

  private hat(t: number, dur: number, vel: number, open: boolean): void {
    this.noiseHit(t, open ? dur : 0.04, vel, 'highpass', 7500);
  }

  private shaker(t: number, vel: number): void {
    this.noiseHit(t, 0.05, vel, 'bandpass', 5200);
  }

  private crash(t: number, vel: number): void {
    this.noiseHit(t, 1.1, vel, 'highpass', 5000);
  }

  private tom(t: number, vel: number, freq: number): void {
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(freq * 0.6, t + 0.16);
    this.env(g, t, 0.5 * vel, 0.003, 0.18);
    o.connect(g);
    g.connect(this.musicBus);
    o.start(t);
    o.stop(t + 0.22);
  }

  private noiseHit(t: number, dur: number, vel: number, type: BiquadFilterType, freq: number): void {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    const g = this.ctx.createGain();
    this.env(g, t, vel, 0.002, dur);
    src.connect(f);
    f.connect(g);
    g.connect(this.musicBus);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.05);
  }

  private bass(t: number, freq: number, dur: number, vel: number): void {
    const o = this.ctx.createOscillator();
    o.type = this.theme.bassWave;
    o.frequency.setValueAtTime(freq, t);
    const sub = this.ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(freq / 2, t);
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.Q.value = 6;
    f.frequency.setValueAtTime(300 + vel * 900, t);
    f.frequency.exponentialRampToValueAtTime(180, t + dur);
    const g = this.ctx.createGain();
    this.env(g, t, 0.34 * vel, 0.004, dur);
    const sg = this.ctx.createGain();
    sg.gain.value = 0.7;
    o.connect(f);
    sub.connect(sg);
    sg.connect(f);
    f.connect(g);
    g.connect(this.musicBus);
    o.start(t);
    sub.start(t);
    o.stop(t + dur + 0.05);
    sub.stop(t + dur + 0.05);
  }

  private chordPad(t: number, chord: readonly [number, number], dur: number, level: number): void {
    const third = chord[1] === 1 ? 4 : 3;
    const notes = [this.scaleMidi(chord[0], 0), this.scaleMidi(chord[0]) + third, this.scaleMidi(chord[0]) + 7, this.scaleMidi(chord[0]) + 12];
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = this.themeId === 'neon' ? 1400 : 1900;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.055 * level + 0.01, t + 0.18);
    g.gain.setValueAtTime(0.055 * level + 0.01, t + dur * 0.7);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    f.connect(g);
    g.connect(this.musicBus);
    for (const n of notes) {
      for (const det of [-7, 7]) {
        const o = this.ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = midiHz(n);
        o.detune.value = det;
        o.connect(f);
        o.start(t);
        o.stop(t + dur + 0.05);
      }
    }
  }

  private stab(t: number, notes: number[], dur: number, vel: number): void {
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(2600, t);
    f.frequency.exponentialRampToValueAtTime(700, t + dur);
    const g = this.ctx.createGain();
    this.env(g, t, vel, 0.006, dur);
    f.connect(g);
    g.connect(this.musicBus);
    for (const n of notes) {
      const o = this.ctx.createOscillator();
      o.type = 'square';
      o.frequency.value = midiHz(n);
      o.connect(f);
      o.start(t);
      o.stop(t + dur + 0.05);
    }
  }

  private pluck(t: number, freq: number, dur: number, vel: number): void {
    const o = this.ctx.createOscillator();
    o.type = this.theme.bellLead ? 'sine' : 'triangle';
    o.frequency.value = freq;
    const g = this.ctx.createGain();
    this.env(g, t, vel, 0.004, dur);
    o.connect(g);
    g.connect(this.musicBus);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private lead(t: number, freq: number, dur: number, vel: number): void {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vel, t + 0.012);
    g.gain.setValueAtTime(vel * 0.8, t + dur * 0.6);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.06);
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(this.theme.bellLead ? 6000 : 2400 + this.dyn.intensity * 2200, t);
    f.Q.value = 1.2;
    f.connect(g);
    g.connect(this.leadBus);
    if (this.theme.bellLead) {
      const o = this.ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = freq;
      const mod = this.ctx.createOscillator();
      mod.type = 'sine';
      mod.frequency.value = freq * 3.01;
      const mg = this.ctx.createGain();
      mg.gain.setValueAtTime(freq * 1.6, t);
      mg.gain.exponentialRampToValueAtTime(freq * 0.05, t + dur);
      mod.connect(mg);
      mg.connect(o.frequency);
      o.connect(f);
      o.start(t);
      mod.start(t);
      o.stop(t + dur + 0.1);
      mod.stop(t + dur + 0.1);
    } else {
      for (const det of [-9, 9]) {
        const o = this.ctx.createOscillator();
        o.type = this.theme.wave;
        o.frequency.value = freq;
        o.detune.value = det;
        // vibrato
        const lfo = this.ctx.createOscillator();
        lfo.frequency.value = 5.5;
        const lg = this.ctx.createGain();
        lg.gain.setValueAtTime(0, t);
        lg.gain.linearRampToValueAtTime(7, t + Math.min(0.25, dur));
        lfo.connect(lg);
        lg.connect(o.detune);
        o.connect(f);
        o.start(t);
        lfo.start(t);
        o.stop(t + dur + 0.1);
        lfo.stop(t + dur + 0.1);
      }
    }
  }

  private riser(t: number, dur: number): void {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.setValueAtTime(400, t);
    f.frequency.exponentialRampToValueAtTime(6000, t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.22, t + dur * 0.95);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.05);
    src.connect(f);
    f.connect(g);
    g.connect(this.musicBus);
    src.start(t);
    src.stop(t + dur + 0.1);
  }
}

export const MUSIC_THEME_IDS = Object.keys(THEMES) as WorldId[];
