/**
 * Procedural Web Audio API synthesizer for SKY CAPY: TURBO RALLY.
 * Zero external sound files; unlocks safely on first user gesture.
 */
export class ArcadeAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private muted = readStoredMute();
  private musicTimer: number | null = null;
  private musicStep = 0;
  private racingIntensity = false;
  private lastDriftSfxAt = 0;

  // Workstream C: dynamic layers (engine hum + drift charge tone)
  private engineOsc: OscillatorNode | null = null;
  private engineOsc2: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;
  private driftOsc: OscillatorNode | null = null;
  private driftGain: GainNode | null = null;
  private lastDriftSeenAt = 0;
  private lastDriftTier = 0;
  private dynTimer: number | null = null;
  private gestureInstalled = false;
  private silentUnlocked = false;

  isMuted(): boolean {
    return this.muted;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    writeStoredMute(muted);
    if (this.masterGain && this.ctx) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      if (muted) {
        // Silence immediately when toggled off
        this.masterGain.gain.setValueAtTime(0, now);
      } else {
        this.masterGain.gain.setTargetAtTime(0.72, now, 0.03);
      }
    }
  }

  toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  setRacingIntensity(racing: boolean): void {
    this.racingIntensity = racing;
    if (this.musicGain && this.ctx) {
      this.musicGain.gain.setTargetAtTime(racing ? 0.24 : 0.13, this.ctx.currentTime, 0.25);
    }
  }

  unlock(): void {
    if (typeof window === 'undefined') return;
    this.installGestureUnlock();
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    if (!this.ctx) {
      try {
        this.ctx = new AudioCtx();
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = this.muted ? 0 : 0.72;
        this.masterGain.connect(this.ctx.destination);

        this.musicGain = this.ctx.createGain();
        this.musicGain.gain.value = this.racingIntensity ? 0.24 : 0.13;
        this.musicGain.connect(this.masterGain);

        this.sfxGain = this.ctx.createGain();
        this.sfxGain.gain.value = 0.65;
        this.sfxGain.connect(this.masterGain);

        // Gentle bus compressor keeps layered SFX from clipping / fatiguing
        try {
          const comp = this.ctx.createDynamicsCompressor();
          comp.threshold.value = -14;
          comp.knee.value = 12;
          comp.ratio.value = 4;
          comp.attack.value = 0.005;
          comp.release.value = 0.15;
          this.masterGain.disconnect();
          this.masterGain.connect(comp);
          comp.connect(this.ctx.destination);
        } catch {
          // keep direct connection
        }

        this.setupDynamicLayers();
        this.startMusicLoop();
      } catch {
        this.ctx = null;
      }
    }
    if (this.ctx && this.ctx.state !== 'running') {
      void this.ctx.resume().catch(() => {});
    }
    this.playSilentUnlockBuffer();
  }

  /**
   * iOS Safari only lets audio start inside a user gesture. Listen (capture) for the
   * first touch/pointer/key anywhere and unlock/resume; keep listening so audio
   * recovers after interruptions (calls, backgrounding, screen lock).
   */
  private installGestureUnlock(): void {
    if (this.gestureInstalled || typeof window === 'undefined') return;
    this.gestureInstalled = true;
    const handler = () => {
      this.unlock();
    };
    const opts: AddEventListenerOptions = { passive: true, capture: true };
    window.addEventListener('pointerdown', handler, opts);
    window.addEventListener('touchend', handler, opts);
    window.addEventListener('touchstart', handler, opts);
    window.addEventListener('keydown', handler, opts);
    window.addEventListener('click', handler, opts);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && this.ctx && this.ctx.state !== 'running') {
        void this.ctx.resume().catch(() => {});
      }
    });
  }

  /** iOS: playing a 1-sample silent buffer inside the gesture fully unlocks Web Audio. */
  private playSilentUnlockBuffer(): void {
    if (!this.ctx || this.silentUnlocked) return;
    try {
      const buf = this.ctx.createBuffer(1, 1, 22050);
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.connect(this.ctx.destination);
      src.start(0);
      this.silentUnlocked = true;
    } catch {
      // ignore
    }
  }

  // -------------------------------------------------------------------------
  // Dynamic layers: engine hum scaled with speed/boost, drift charge tone
  // -------------------------------------------------------------------------
  private setupDynamicLayers(): void {
    if (!this.ctx || !this.sfxGain || this.engineOsc) return;
    try {
      const ctx = this.ctx;
      this.engineFilter = ctx.createBiquadFilter();
      this.engineFilter.type = 'lowpass';
      this.engineFilter.frequency.value = 520;
      this.engineFilter.Q.value = 0.8;

      this.engineGain = ctx.createGain();
      this.engineGain.gain.value = 0;
      this.engineFilter.connect(this.engineGain);
      this.engineGain.connect(this.sfxGain);

      this.engineOsc = ctx.createOscillator();
      this.engineOsc.type = 'sawtooth';
      this.engineOsc.frequency.value = 62;
      this.engineOsc.connect(this.engineFilter);
      this.engineOsc.start();

      this.engineOsc2 = ctx.createOscillator();
      this.engineOsc2.type = 'triangle';
      this.engineOsc2.frequency.value = 93;
      const g2 = ctx.createGain();
      g2.gain.value = 0.5;
      this.engineOsc2.connect(g2);
      g2.connect(this.engineFilter);
      this.engineOsc2.start();

      this.driftGain = ctx.createGain();
      this.driftGain.gain.value = 0;
      this.driftGain.connect(this.sfxGain);
      this.driftOsc = ctx.createOscillator();
      this.driftOsc.type = 'triangle';
      this.driftOsc.frequency.value = 520;
      this.driftOsc.connect(this.driftGain);
      this.driftOsc.start();

      if (this.dynTimer === null) {
        this.dynTimer = window.setInterval(() => this.updateDynamicLayers(), 70);
      }
    } catch {
      // dynamic layers are optional
    }
  }

  private updateDynamicLayers(): void {
    if (!this.ctx || !this.engineGain || !this.engineOsc) return;
    const now = this.ctx.currentTime;
    const ds = typeof document !== 'undefined' ? document.documentElement.dataset : {};
    const racing = this.racingIntensity && ds.scRace === '1';
    const audible = racing && !this.muted && this.ctx.state === 'running';

    const speed = Number(ds.scSpeed ?? '0');
    const norm = Number.isFinite(speed) ? Math.max(0, Math.min(1, (speed - 20) / 100)) : 0.3;
    const boosting = ds.scBoost === '1';

    const baseFreq = 56 + norm * 58 + (boosting ? 16 : 0);
    this.engineOsc.frequency.setTargetAtTime(baseFreq, now, 0.12);
    this.engineOsc2?.frequency.setTargetAtTime(baseFreq * 1.5, now, 0.12);
    this.engineFilter?.frequency.setTargetAtTime(420 + norm * 900 + (boosting ? 500 : 0), now, 0.15);
    const targetGain = audible ? 0.035 + norm * 0.035 + (boosting ? 0.015 : 0) : 0;
    this.engineGain.gain.setTargetAtTime(targetGain, now, audible ? 0.2 : 0.08);

    // Drift charge tone: rises with drift tier while drift sparks keep arriving
    if (this.driftGain && this.driftOsc) {
      const drifting = performance.now() - this.lastDriftSeenAt < 260 && this.lastDriftTier > 0;
      const tier = this.lastDriftTier;
      const dg = audible && drifting ? (tier >= 3 ? 0.058 : tier >= 2 ? 0.05 : 0.035) : 0;
      this.driftGain.gain.setTargetAtTime(dg, now, dg > 0 ? 0.08 : 0.06);
      if (drifting) {
        this.driftOsc.frequency.setTargetAtTime(tier >= 3 ? 1175 : tier >= 2 ? 880 : 590, now, 0.1);
      }
    }
  }

  private startMusicLoop(): void {
    if (this.musicTimer !== null) return;
    // Sunny upbeat 136 BPM eighth-note arcade rally progression (C major / A minor pentatonic)
    const bassNotes = [130.81, 130.81, 146.83, 146.83, 164.81, 164.81, 196.0, 174.61];
    const leadNotes = [
      523.25, 659.25, 783.99, 659.25, 880.0, 783.99, 659.25, 587.33,
      523.25, 659.25, 783.99, 1046.5, 880.0, 783.99, 659.25, 783.99,
    ];

    this.musicTimer = window.setInterval(() => {
      if (!this.ctx || !this.musicGain || this.ctx.state !== 'running' || this.muted) return;
      const now = this.ctx.currentTime;
      const step = this.musicStep++;

      // Bouncy triangle bass
      const bassFreq = bassNotes[Math.floor(step / 2) % bassNotes.length]!;
      if (step % 2 === 0) {
        this.tone(bassFreq, 'triangle', 0.16, 0.32, this.musicGain, now);
      }

      // Bright arcade synth arpeggio
      const leadFreq = leadNotes[step % leadNotes.length]!;
      const arpVol = this.racingIntensity ? 0.17 : 0.1;
      this.tone(leadFreq, 'square', 0.09, arpVol, this.musicGain, now, 1800);

      // Punchy kick on quarter notes during active racing
      if (this.racingIntensity && step % 2 === 0) {
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(145, now);
        osc.frequency.exponentialRampToValueAtTime(42, now + 0.09);
        g.gain.setValueAtTime(0.32, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
        osc.connect(g);
        g.connect(this.musicGain);
        osc.start(now);
        osc.stop(now + 0.11);
      }

      // Crisp off-beat hi-hat tick
      if (this.racingIntensity && step % 2 === 1) {
        this.noiseBurst(0.035, 0.07, 6500, this.musicGain, now);
      }
    }, 220);
  }

  private tone(
    freq: number,
    type: OscillatorType,
    duration: number,
    volume: number,
    dest: AudioNode,
    startTime: number,
    filterHz?: number,
    endFreq?: number,
  ): void {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, startTime);
    if (endFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), startTime + duration);
    }
    g.gain.setValueAtTime(volume, startTime);
    g.gain.exponentialRampToValueAtTime(0.0008, startTime + duration);

    if (filterHz) {
      const filt = this.ctx.createBiquadFilter();
      filt.type = 'lowpass';
      filt.frequency.setValueAtTime(filterHz, startTime);
      osc.connect(filt);
      filt.connect(g);
    } else {
      osc.connect(g);
    }
    g.connect(dest);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.015);
  }

  private noiseBurst(
    duration: number,
    volume: number,
    highpassHz: number,
    dest: AudioNode,
    startTime: number,
  ): void {
    if (!this.ctx) return;
    const sampleCount = Math.max(1, Math.floor(this.ctx.sampleRate * duration));
    const buffer = this.ctx.createBuffer(1, sampleCount, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < sampleCount; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.setValueAtTime(highpassHz, startTime);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(volume, startTime);
    g.gain.exponentialRampToValueAtTime(0.001, startTime + duration);

    src.connect(filter);
    filter.connect(g);
    g.connect(dest);
    src.start(startTime);
  }

  private ready(): boolean {
    return !!this.ctx && !!this.sfxGain && this.ctx.state === 'running' && !this.muted;
  }

  playBlaster(): void {
    if (!this.ready()) return;
    const t = this.ctx!.currentTime;
    this.tone(980, 'sawtooth', 0.11, 0.22, this.sfxGain!, t, 2800, 290);
    this.tone(1320, 'triangle', 0.08, 0.14, this.sfxGain!, t, undefined, 420);
  }

  playBarrelRoll(): void {
    if (!this.ready()) return;
    const t = this.ctx!.currentTime;
    this.tone(260, 'sine', 0.28, 0.26, this.sfxGain!, t, undefined, 780);
    this.tone(520, 'triangle', 0.3, 0.1, this.sfxGain!, t + 0.06, undefined, 300);
    this.noiseBurst(0.3, 0.16, 1200, this.sfxGain!, t);
  }

  playRing(combo: number): void {
    if (!this.ready()) return;
    const t = this.ctx!.currentTime;
    const scale = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66, 1318.51];
    const base = scale[Math.min(scale.length - 1, Math.max(0, combo - 1))]!;
    this.tone(base, 'triangle', 0.18, 0.28, this.sfxGain!, t);
    this.tone(base * 1.5, 'sine', 0.22, 0.2, this.sfxGain!, t + 0.055);
    this.tone(base * 2, 'sine', 0.3, 0.08, this.sfxGain!, t + 0.1);
  }

  playBoostPad(): void {
    if (!this.ready()) return;
    const t = this.ctx!.currentTime;
    this.tone(330, 'sawtooth', 0.26, 0.2, this.sfxGain!, t, 2400, 990);
    this.tone(495, 'triangle', 0.24, 0.18, this.sfxGain!, t + 0.04, undefined, 1320);
  }

  playDriftSpark(tier: number): void {
    if (!this.ready()) return;
    const now = performance.now();
    if (now - this.lastDriftSfxAt < 180) return;
    this.lastDriftSfxAt = now;
    this.lastDriftSeenAt = now;
    this.lastDriftTier = tier;
    const t = this.ctx!.currentTime;
    this.noiseBurst(0.08, tier >= 2 ? 0.11 : 0.07, tier >= 2 ? 3200 : 4400, this.sfxGain!, t);
    if (tier >= 2) {
      this.tone(880, 'sine', 0.06, 0.08, this.sfxGain!, t, undefined, 1180);
    }
  }

  playDriftBoost(tier: number): void {
    if (!this.ready()) return;
    const t = this.ctx!.currentTime;
    const start = tier >= 2 ? 440 : 340;
    this.tone(start, 'sawtooth', 0.24, 0.22, this.sfxGain!, t, 2600, start * 2.4);
    this.noiseBurst(tier >= 2 ? 0.32 : 0.24, 0.12, 1400, this.sfxGain!, t);
    if (tier >= 2) {
      this.tone(start * 1.5, 'triangle', 0.3, 0.12, this.sfxGain!, t + 0.05, undefined, start * 3.2);
    }
  }

  playCratePickup(): void {
    if (!this.ready()) return;
    const t = this.ctx!.currentTime;
    const ticks = [520, 660, 780, 920];
    ticks.forEach((f, idx) => {
      this.tone(f, 'square', 0.06, 0.12, this.sfxGain!, t + idx * 0.07, 2200);
    });
  }

  playItemReady(): void {
    if (!this.ready()) return;
    const t = this.ctx!.currentTime;
    this.tone(784, 'triangle', 0.12, 0.24, this.sfxGain!, t);
    this.tone(1046.5, 'triangle', 0.2, 0.28, this.sfxGain!, t + 0.08);
  }

  playCoconutLaunch(): void {
    if (!this.ready()) return;
    const t = this.ctx!.currentTime;
    this.tone(620, 'square', 0.12, 0.2, this.sfxGain!, t, 2000, 1280);
    this.tone(920, 'sine', 0.18, 0.18, this.sfxGain!, t + 0.08, undefined, 540);
  }

  playPepper(): void {
    if (!this.ready()) return;
    const t = this.ctx!.currentTime;
    this.tone(240, 'sawtooth', 0.42, 0.24, this.sfxGain!, t, 2600, 1180);
    this.noiseBurst(0.35, 0.18, 900, this.sfxGain!, t);
  }

  playShieldWave(): void {
    if (!this.ready()) return;
    const t = this.ctx!.currentTime;
    this.tone(180, 'sine', 0.45, 0.36, this.sfxGain!, t, undefined, 52);
    this.tone(540, 'triangle', 0.28, 0.22, this.sfxGain!, t, undefined, 160);
  }

  playJam(): void {
    if (!this.ready()) return;
    const t = this.ctx!.currentTime;
    this.tone(360, 'sine', 0.22, 0.25, this.sfxGain!, t, undefined, 110);
    this.tone(220, 'triangle', 0.18, 0.2, this.sfxGain!, t + 0.05, undefined, 85);
  }

  playHit(): void {
    if (!this.ready()) return;
    const t = this.ctx!.currentTime;
    this.tone(320, 'sawtooth', 0.26, 0.28, this.sfxGain!, t, 1400, 82);
    this.noiseBurst(0.14, 0.18, 700, this.sfxGain!, t);
  }

  playDeflect(): void {
    if (!this.ready()) return;
    const t = this.ctx!.currentTime;
    this.tone(1120, 'triangle', 0.16, 0.28, this.sfxGain!, t, undefined, 1980);
    this.tone(1680, 'sine', 0.22, 0.24, this.sfxGain!, t + 0.05, undefined, 2400);
  }

  playPinata(): void {
    if (!this.ready()) return;
    const t = this.ctx!.currentTime;
    this.noiseBurst(0.12, 0.22, 1600, this.sfxGain!, t);
    this.tone(660, 'triangle', 0.14, 0.24, this.sfxGain!, t, undefined, 1320);
    this.tone(990, 'sine', 0.18, 0.2, this.sfxGain!, t + 0.06, undefined, 1580);
  }

  playCountdown(val: number): void {
    if (!this.ready()) return;
    const t = this.ctx!.currentTime;
    if (val > 0) {
      this.tone(440, 'triangle', 0.18, 0.3, this.sfxGain!, t);
      this.tone(660, 'sine', 0.12, 0.14, this.sfxGain!, t);
    } else {
      // GO! fanfare chord
      this.tone(523.25, 'sawtooth', 0.35, 0.2, this.sfxGain!, t, 2800);
      this.tone(659.25, 'triangle', 0.38, 0.24, this.sfxGain!, t + 0.04);
      this.tone(783.99, 'triangle', 0.42, 0.24, this.sfxGain!, t + 0.08);
      this.tone(1046.5, 'sine', 0.48, 0.28, this.sfxGain!, t + 0.12);
    }
  }

  playLap(): void {
    if (!this.ready()) return;
    const t = this.ctx!.currentTime;
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
      this.tone(f, 'triangle', 0.16, 0.22, this.sfxGain!, t + i * 0.075);
    });
  }

  playFinish(): void {
    if (!this.ready()) return;
    const t = this.ctx!.currentTime;
    const fanfare = [523.25, 659.25, 783.99, 1046.5, 783.99, 1046.5, 1318.51];
    fanfare.forEach((f, i) => {
      this.tone(f, 'triangle', i === fanfare.length - 1 ? 0.55 : 0.14, 0.26, this.sfxGain!, t + i * 0.11);
    });
  }

  dispose(): void {
    if (this.musicTimer !== null) {
      clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
    if (this.dynTimer !== null) {
      clearInterval(this.dynTimer);
      this.dynTimer = null;
    }
    for (const o of [this.engineOsc, this.engineOsc2, this.driftOsc]) {
      try {
        o?.stop();
      } catch {
        // ignore
      }
    }
    this.engineOsc = null;
    this.engineOsc2 = null;
    this.driftOsc = null;
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}

const MUTE_KEY = 'skycapy.muted';

function readStoredMute(): boolean {
  try {
    return typeof window !== 'undefined' && window.localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    return false;
  }
}

function writeStoredMute(muted: boolean): void {
  try {
    window.localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
  } catch {
    // storage unavailable — ignore
  }
}
