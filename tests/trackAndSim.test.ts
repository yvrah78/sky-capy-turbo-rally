import { describe, expect, it } from 'vitest';
import {
  MAX_SHIELDS,
  MIN_RACERS_WITH_BOTS,
  TICK_DT,
  TOTAL_LAPS,
  TRACK_HALF_WIDTH,
  TRACK_MAX_ALTITUDE,
  TRACK_MIN_ALTITUDE,
} from '../src/shared/constants.js';
import { NEUTRAL_INPUT, RaceSimulation } from '../src/shared/simulation.js';
import { DEFAULT_TRACK } from '../src/shared/track.js';
import type { PlayerInput } from '../src/shared/types.js';

function advancePastCountdown(sim: RaceSimulation): void {
  const empty = new Map<string, PlayerInput>();
  for (let i = 0; i < 80 && sim.phase === 'countdown'; i++) {
    sim.step(TICK_DT, empty);
  }
  expect(sim.phase).toBe('racing');
}

describe('SkyTrack spline & RaceSimulation mechanics', () => {
  it('builds a closed, continuous sky-circuit spline with gameplay features', () => {
    expect(DEFAULT_TRACK.length).toBeGreaterThan(1200);
    const start = DEFAULT_TRACK.sampleAt(0).pos;
    const end = DEFAULT_TRACK.sampleAt(DEFAULT_TRACK.length - 0.001).pos;
    const gap = Math.hypot(start.x - end.x, start.y - end.y, start.z - end.z);
    expect(gap).toBeLessThan(0.5);

    expect(DEFAULT_TRACK.rings.length).toBeGreaterThanOrEqual(12);
    expect(DEFAULT_TRACK.boostPads.length).toBeGreaterThanOrEqual(8);
    expect(DEFAULT_TRACK.crates.length).toBeGreaterThanOrEqual(12);
    expect(DEFAULT_TRACK.pinatas.length).toBeGreaterThanOrEqual(10);

    // Signed delta wraps symmetrically across seam
    expect(DEFAULT_TRACK.signedDeltaS(DEFAULT_TRACK.length - 10, 15)).toBeCloseTo(25, 3);
    expect(DEFAULT_TRACK.signedDeltaS(15, DEFAULT_TRACK.length - 10)).toBeCloseTo(-25, 3);
  });

  it('fills solo rooms with AI bots up to 6 racers and keeps racers inside soft elastic track bounds', () => {
    const sim = new RaceSimulation(DEFAULT_TRACK, () => 0.5);
    sim.startRace([{ id: 'p1', name: 'CapyHero', pilot: 'capy', isHost: true, ready: true }]);
    expect(sim.racers).toHaveLength(MIN_RACERS_WITH_BOTS);
    advancePastCountdown(sim);

    const inputs = new Map<string, PlayerInput>([
      ['p1', { ...NEUTRAL_INPUT, steer: 1, pitch: 1 }],
    ]);
    for (let i = 0; i < 60; i++) {
      sim.step(TICK_DT, inputs);
    }

    const p1 = sim.racers.find((r) => r.id === 'p1')!;
    expect(Math.abs(p1.lateral)).toBeLessThanOrEqual(TRACK_HALF_WIDTH);
    expect(p1.altitude).toBeGreaterThanOrEqual(TRACK_MIN_ALTITUDE);
    expect(p1.altitude).toBeLessThanOrEqual(TRACK_MAX_ALTITUDE);
    expect(p1.totalProgress).toBeGreaterThan(100);
  });

  it('charges blue -> gold drift sparks and unleashes Drift Mini-Turbo on release', () => {
    const sim = new RaceSimulation(DEFAULT_TRACK, () => 0.5);
    sim.startRace([{ id: 'p1', name: 'Drifter', pilot: 'shiba', isHost: true, ready: true }]);
    advancePastCountdown(sim);

    const driftOn = new Map<string, PlayerInput>([
      ['p1', { ...NEUTRAL_INPUT, steer: 1, drift: true }],
    ]);
    // 1.3s of drifting should reach gold tier (2)
    for (let i = 0; i < 26; i++) {
      sim.step(TICK_DT, driftOn);
    }
    const p1 = sim.racers.find((r) => r.id === 'p1')!;
    expect(p1.driftTier).toBe(2);

    const driftOff = new Map<string, PlayerInput>([
      ['p1', { ...NEUTRAL_INPUT, steer: 0, drift: false }],
    ]);
    const evs = sim.step(TICK_DT, driftOff);
    expect(evs.some((e) => e.kind === 'drift_boost' && e.racerId === 'p1' && e.value === 2)).toBe(
      true,
    );
    expect(p1.boostTimer).toBeGreaterThan(1.0);
  });

  it('triggers Golden Ring combo, Mystery Crate pickup, and Piñata shatter via blaster', () => {
    const sim = new RaceSimulation(DEFAULT_TRACK, () => 0.2);
    sim.startRace([{ id: 'p1', name: 'Ace', pilot: 'tuco', isHost: true, ready: true }]);
    advancePastCountdown(sim);

    const p1 = sim.racers.find((r) => r.id === 'p1')!;
    const ring = DEFAULT_TRACK.rings[0]!;
    p1.s = DEFAULT_TRACK.wrapS(ring.s - 2);
    p1.lateral = ring.lateral;
    p1.altitude = ring.altitude;

    const ringEvs = sim.step(TICK_DT, new Map([['p1', NEUTRAL_INPUT]]));
    expect(ringEvs.some((e) => e.kind === 'ring' && e.racerId === 'p1')).toBe(true);
    expect(p1.ringCombo).toBe(1);
    expect(p1.stats.rings).toBe(1);

    // Mystery Crate pickup
    const crate = DEFAULT_TRACK.crates[0]!;
    p1.s = DEFAULT_TRACK.wrapS(crate.s - 1);
    p1.lateral = crate.lateral;
    p1.altitude = crate.altitude;
    const crateEvs = sim.step(TICK_DT, new Map([['p1', NEUTRAL_INPUT]]));
    expect(crateEvs.some((e) => e.kind === 'crate' && e.racerId === 'p1')).toBe(true);
    expect(sim.crateCooldowns[crate.id]).toBeGreaterThan(0);

    // Piñata shatter via plasma bolt
    const pin = DEFAULT_TRACK.pinatas[0]!;
    p1.s = DEFAULT_TRACK.wrapS(pin.s - 12);
    p1.lateral = pin.lateral;
    p1.altitude = pin.altitude;
    p1.fireCooldown = 0;

    let smashed = false;
    for (let i = 0; i < 8; i++) {
      const evs = sim.step(
        TICK_DT,
        new Map([['p1', { ...NEUTRAL_INPUT, fire: i === 0 }]]),
      );
      if (evs.some((e) => e.kind === 'pinata' && e.racerId === 'p1')) {
        smashed = true;
        break;
      }
    }
    expect(smashed).toBe(true);
    expect(p1.stats.pinatas).toBe(1);
  });

  it('supports all 4 items: Comet Coconut homing + Barrel Roll deflection, Turbo Pepper, Bubble Shield, Sticky Jam', () => {
    const sim = new RaceSimulation(DEFAULT_TRACK, () => 0.5);
    sim.startRace([
      { id: 'p1', name: 'Attacker', pilot: 'capy', isHost: true, ready: true },
      { id: 'p2', name: 'Defender', pilot: 'axol', isHost: false, ready: true },
    ]);
    advancePastCountdown(sim);

    const p1 = sim.racers.find((r) => r.id === 'p1')!;
    const p2 = sim.racers.find((r) => r.id === 'p2')!;

    // 1. Comet Coconut launched by p1, triggers incomingLock on p2, deflected by p2 Barrel Roll!
    p1.s = 200;
    p1.lateral = 0;
    p1.altitude = 3;
    p1.totalProgress = 200;
    p1.item = 'coconut';

    p2.s = 234;
    p2.lateral = 0;
    p2.altitude = 3;
    p2.totalProgress = 234;
    p2.rollCooldown = 0;

    let sawIncomingLock = false;
    let deflected = false;
    for (let i = 0; i < 20; i++) {
      const evs = sim.step(
        TICK_DT,
        new Map([
          ['p1', { ...NEUTRAL_INPUT, useItem: i === 0 }],
          ['p2', { ...NEUTRAL_INPUT, roll: i === 3 }],
        ]),
      );
      if (p2.incomingLock) sawIncomingLock = true;
      if (evs.some((e) => e.kind === 'deflect' && e.racerId === 'p2')) {
        deflected = true;
        break;
      }
    }
    expect(sawIncomingLock).toBe(true);
    expect(deflected).toBe(true);
    expect(p2.stats.deflections).toBe(1);

    // 2. Turbo Pepper
    p1.item = 'pepper';
    p1.jamTimer = 1.5;
    const pepEvs = sim.step(TICK_DT, new Map([['p1', { ...NEUTRAL_INPUT, useItem: true }]]));
    expect(pepEvs.some((e) => e.kind === 'pepper' && e.racerId === 'p1')).toBe(true);
    expect(p1.pepperTimer).toBeGreaterThan(2.0);
    expect(p1.jamTimer).toBe(0);

    // 3. Bubble Shield shockwave knocks nearby rival & restores shields
    p1.shields = 1;
    p1.item = 'shield';
    p1.s = 500;
    p1.lateral = 0;
    p2.s = 510;
    p2.lateral = 2;
    p2.rollTimer = 0;
    const shieldEvs = sim.step(TICK_DT, new Map([['p1', { ...NEUTRAL_INPUT, useItem: true }]]));
    expect(shieldEvs.some((e) => e.kind === 'shield_wave' && e.racerId === 'p1')).toBe(true);
    expect(p1.shields).toBe(MAX_SHIELDS);
    expect(p2.stunTimer).toBeGreaterThan(0);

    // 4. Sticky Jam Cloud dropped behind p2 slows p1
    p1.pepperTimer = 0;
    p2.stunTimer = 0;
    p2.item = 'jam';
    p2.s = 700;
    p2.lateral = 0;
    p2.altitude = 3;
    const dropEvs = sim.step(TICK_DT, new Map([['p2', { ...NEUTRAL_INPUT, useItem: true }]]));
    expect(dropEvs.some((e) => e.kind === 'jam_drop')).toBe(true);
    expect(sim.hazards).toHaveLength(1);

    // Move p1 directly into jam hazard
    p1.s = sim.hazards[0]!.s;
    p1.lateral = sim.hazards[0]!.lateral;
    p1.altitude = sim.hazards[0]!.altitude;
    const jamHitEvs = sim.step(TICK_DT, new Map([['p1', NEUTRAL_INPUT]]));
    expect(jamHitEvs.some((e) => e.kind === 'jam_hit' && e.targetId === 'p1')).toBe(true);
    expect(p1.jamTimer).toBeGreaterThan(1.5);
  });

  it('tracks 3 laps cleanly and transitions to finished standings', () => {
    const sim = new RaceSimulation(DEFAULT_TRACK, () => 0.5);
    sim.startRace([{ id: 'p1', name: 'Champ', pilot: 'capy', isHost: true, ready: true }]);
    advancePastCountdown(sim);

    const p1 = sim.racers.find((r) => r.id === 'p1')!;
    const L = DEFAULT_TRACK.length;

    // Cross start/finish arch 4 times (lap 0->1->2->3->finish)
    for (let lapCross = 0; lapCross <= TOTAL_LAPS; lapCross++) {
      p1.s = L - 2;
      p1.speed = 80;
      sim.step(TICK_DT, new Map([['p1', NEUTRAL_INPUT]]));
    }

    expect(p1.finished).toBe(true);
    expect(p1.finishTimeMs).not.toBeNull();
    expect(sim.phase).toBe('finished');
  });
});
