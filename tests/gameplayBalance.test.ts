import { describe, expect, it } from 'vitest';
import {
  BOT_ROSTER,
  DRIFT_TIER3_CHARGE_SEC,
  PEPPER_COMEBACK_DURATION_SEC,
  PEPPER_DURATION_SEC,
  ROLL_DURATION,
  TICK_DT,
} from '../src/shared/constants.js';
import {
  NEUTRAL_INPUT,
  RaceSimulation,
  itemWeightsForRank,
} from '../src/shared/simulation.js';
import { DEFAULT_TRACK } from '../src/shared/track.js';
import type { GameEvent, PlayerInput } from '../src/shared/types.js';

function advancePastCountdown(sim: RaceSimulation): void {
  const empty = new Map<string, PlayerInput>();
  for (let i = 0; i < 80 && sim.phase === 'countdown'; i++) sim.step(TICK_DT, empty);
  expect(sim.phase).toBe('racing');
}

const solo = [{ id: 'p1', name: 'Tester', pilot: 'capy' as const, isHost: true, ready: true }];

function driftFor(sim: RaceSimulation, ticks: number): void {
  const on = new Map<string, PlayerInput>([['p1', { ...NEUTRAL_INPUT, steer: 1, drift: true }]]);
  for (let i = 0; i < ticks; i++) sim.step(TICK_DT, on);
}

function releaseDrift(sim: RaceSimulation): GameEvent[] {
  return sim.step(TICK_DT, new Map([['p1', { ...NEUTRAL_INPUT }]]));
}

describe('WS-D gameplay balance', () => {
  it('charges 3 drift tiers (mini/super/ultra) with scaling boost duration and event tier payload', () => {
    const results: Array<{ tier: number; boost: number; energy: number }> = [];
    for (const ticks of [14, 28, 46]) {
      const sim = new RaceSimulation(DEFAULT_TRACK, () => 0.5);
      sim.startRace(solo);
      advancePastCountdown(sim);
      const p1 = sim.racers.find((r) => r.id === 'p1')!;
      driftFor(sim, ticks);
      const tier = p1.driftTier;
      p1.boostTimer = 0;
      p1.boostEnergy = 0;
      const evs = releaseDrift(sim);
      const ev = evs.find((e) => e.kind === 'drift_boost' && e.racerId === 'p1');
      expect(ev?.value).toBe(tier);
      results.push({ tier, boost: p1.boostTimer, energy: p1.boostEnergy });
    }
    expect(results.map((r) => r.tier)).toEqual([1, 2, 3]);
    expect(results[0]!.boost).toBeLessThan(results[1]!.boost);
    expect(results[1]!.boost).toBeLessThan(results[2]!.boost);
    expect(results[2]!.boost).toBeGreaterThan(1.8);
    expect(results[0]!.energy).toBeLessThan(results[1]!.energy);
    expect(results[1]!.energy).toBeLessThan(results[2]!.energy);
    expect(DRIFT_TIER3_CHARGE_SEC).toBeGreaterThan(1.3);
  });

  it('does not grant a drift boost when released before tier 1', () => {
    const sim = new RaceSimulation(DEFAULT_TRACK, () => 0.5);
    sim.startRace(solo);
    advancePastCountdown(sim);
    driftFor(sim, 4);
    const p1 = sim.racers.find((r) => r.id === 'p1')!;
    expect(p1.driftTier).toBe(0);
    const evs = releaseDrift(sim);
    expect(evs.some((e) => e.kind === 'drift_boost' && e.racerId === 'p1')).toBe(false);
  });

  it('rewards successive ring combos with longer boosts and exposes combo window in snapshot', () => {
    const sim = new RaceSimulation(DEFAULT_TRACK, () => 0.5);
    sim.startRace(solo);
    advancePastCountdown(sim);
    const p1 = sim.racers.find((r) => r.id === 'p1')!;
    const boosts: number[] = [];
    for (const ring of DEFAULT_TRACK.rings.slice(0, 3)) {
      p1.s = DEFAULT_TRACK.wrapS(ring.s - 2);
      p1.lateral = ring.lateral;
      p1.altitude = ring.altitude;
      p1.boostTimer = 0;
      sim.step(TICK_DT, new Map([['p1', NEUTRAL_INPUT]]));
      boosts.push(p1.boostTimer);
    }
    expect(p1.ringCombo).toBe(3);
    expect(boosts[1]!).toBeGreaterThan(boosts[0]!);
    expect(boosts[2]!).toBeGreaterThan(boosts[1]!);
    const snap = sim.toSnapshot([]).racers.find((r) => r.id === 'p1')!;
    expect(snap.ringCombo).toBe(3);
    expect(snap.ringComboTimer).toBeGreaterThan(0);
    expect(typeof snap.driftCharge).toBe('number');
  });

  it('weights items by rank: leader defensive, trailing comeback, all weights normalized', () => {
    const total = 6;
    const lead = itemWeightsForRank(1, total);
    const mid = itemWeightsForRank(3, total);
    const tail = itemWeightsForRank(6, total);
    for (const w of [lead, mid, tail]) {
      expect(w.coconut + w.pepper + w.shield + w.jam).toBeCloseTo(1, 6);
      for (const v of Object.values(w)) expect(v).toBeGreaterThanOrEqual(0);
    }
    expect(lead.shield + lead.jam).toBeGreaterThan(0.7);
    expect(lead.coconut).toBeLessThan(0.1);
    expect(tail.pepper + tail.coconut).toBeGreaterThan(0.75);
    expect(tail.pepper + tail.coconut).toBeGreaterThan(mid.pepper + mid.coconut);
    expect(mid.shield + mid.jam).toBeGreaterThan(tail.shield + tail.jam);
  });

  it('gives trailing racers a longer Turbo Pepper overdrive surge than the leader', () => {
    const humans = Array.from({ length: 6 }, (_, i) => ({
      id: 'p' + (i + 1),
      name: 'Racer' + (i + 1),
      pilot: 'capy' as const,
      isHost: i === 0,
      ready: true,
    }));
    const sim = new RaceSimulation(DEFAULT_TRACK, () => 0.5);
    sim.startRace(humans);
    advancePastCountdown(sim);
    const leader = sim.racers[0]!;
    const last = sim.racers[5]!;
    leader.rank = 1;
    last.rank = 6;
    leader.item = 'pepper';
    last.item = 'pepper';
    sim.step(
      TICK_DT,
      new Map<string, PlayerInput>([
        ['p1', { ...NEUTRAL_INPUT, useItem: true }],
        ['p6', { ...NEUTRAL_INPUT, useItem: true }],
      ]),
    );
    expect(leader.pepperTimer).toBeLessThanOrEqual(PEPPER_DURATION_SEC);
    expect(leader.pepperTimer).toBeGreaterThan(PEPPER_DURATION_SEC - 0.1);
    expect(last.pepperTimer).toBeGreaterThan(PEPPER_DURATION_SEC);
    expect(last.pepperTimer).toBeLessThanOrEqual(PEPPER_COMEBACK_DURATION_SEC);
  });

  it('separates overlapping and vertically stacked karts with finite bouncy pushes (no stuck loops)', () => {
    const sim = new RaceSimulation(DEFAULT_TRACK, () => 0.5);
    sim.startRace([
      { id: 'p1', name: 'A', pilot: 'capy', isHost: true, ready: true },
      { id: 'p2', name: 'B', pilot: 'axol', isHost: false, ready: true },
    ]);
    advancePastCountdown(sim);
    const a = sim.racers.find((r) => r.id === 'p1')!;
    const b = sim.racers.find((r) => r.id === 'p2')!;
    const idle = new Map<string, PlayerInput>([
      ['p1', NEUTRAL_INPUT],
      ['p2', NEUTRAL_INPUT],
    ]);

    for (const r of [a, b]) {
      r.s = 300;
      r.lateral = 0;
      r.altitude = 3;
    }
    sim.step(TICK_DT, idle);
    expect(Number.isFinite(a.lateral) && Number.isFinite(b.lateral)).toBe(true);
    expect(Math.hypot(b.lateral - a.lateral, b.altitude - a.altitude)).toBeGreaterThan(0.3);

    a.s = 400;
    b.s = 400;
    a.lateral = 2;
    b.lateral = 2;
    a.altitude = 3;
    b.altitude = 4.2;
    for (let i = 0; i < 6; i++) {
      a.s = 400;
      b.s = 400;
      sim.step(TICK_DT, idle);
    }
    const sep = Math.hypot(b.lateral - a.lateral, b.altitude - a.altitude);
    expect(sep).toBeGreaterThan(2.6);

    a.s = 500;
    b.s = 500.5;
    a.lateral = 17.5;
    b.lateral = 17.8;
    a.altitude = 3;
    b.altitude = 3;
    for (let i = 0; i < 10; i++) sim.step(TICK_DT, idle);
    for (const r of [a, b]) {
      expect(Math.abs(r.lateral)).toBeLessThanOrEqual(18);
      expect(Number.isFinite(r.lateral)).toBe(true);
    }
    expect(Math.hypot(b.lateral - a.lateral, b.altitude - a.altitude)).toBeGreaterThan(2.0);
  });

  it('has a generous barrel-roll dodge window', () => {
    expect(ROLL_DURATION).toBeGreaterThanOrEqual(0.65);
  });

  it('gives AI bots cute unique roster names with personalities and keeps full races finite & bounded', () => {
    const names = BOT_ROSTER.map((b) => b.name);
    expect(new Set(names).size).toBe(names.length);
    expect(BOT_ROSTER.every((b) => typeof b.personality === 'string')).toBe(true);

    const sim = new RaceSimulation(DEFAULT_TRACK);
    sim.startRace(solo);
    const bots = sim.racers.filter((r) => r.isBot);
    expect(bots).toHaveLength(5);
    expect(bots.map((b) => b.name)).toEqual(BOT_ROSTER.slice(0, 5).map((b) => b.name + ' [AI]'));
    advancePastCountdown(sim);

    const inputs = new Map<string, PlayerInput>([['p1', { ...NEUTRAL_INPUT, fire: true }]]);
    for (let i = 0; i < 20 * 150 && sim.phase === 'racing'; i++) {
      sim.step(TICK_DT, inputs);
      for (const r of sim.racers) {
        expect(Number.isFinite(r.s) && Number.isFinite(r.lateral) && Number.isFinite(r.speed)).toBe(true);
        expect(Math.abs(r.lateral)).toBeLessThanOrEqual(18);
      }
    }
    for (const b of bots) expect(b.totalProgress).toBeGreaterThan(300);
  });

  it('keeps track features dense: something interactive at least every ~2.5s of racing', () => {
    const L = DEFAULT_TRACK.length;
    const positions = [
      ...DEFAULT_TRACK.rings.map((r) => r.s),
      ...DEFAULT_TRACK.boostPads.map((r) => r.s),
      ...DEFAULT_TRACK.crates.map((r) => r.s),
      ...DEFAULT_TRACK.pinatas.map((r) => r.s),
    ].sort((a, b) => a - b);
    let maxGap = L - positions[positions.length - 1]! + positions[0]!;
    for (let i = 1; i < positions.length; i++) {
      maxGap = Math.max(maxGap, positions[i]! - positions[i - 1]!);
    }
    expect(maxGap / 70).toBeLessThan(2.0);
    expect(DEFAULT_TRACK.rings.some((r) => r.altitude >= 6.5)).toBe(true);
    expect(DEFAULT_TRACK.boostPads.length).toBeGreaterThanOrEqual(10);
  });

  it('slides smoothly along outer wall during drift without harsh pinball rebound', () => {
    const sim = new RaceSimulation(DEFAULT_TRACK, () => 0.5);
    sim.startRace(solo);
    advancePastCountdown(sim);
    const p1 = sim.racers.find((r) => r.id === 'p1')!;
    p1.lateral = 17.6;
    p1.latVel = 18;
    p1.driftDir = 1;
    const inputs = new Map<string, PlayerInput>([['p1', { ...NEUTRAL_INPUT, steer: 1, drift: true }]]);
    sim.step(TICK_DT, inputs);
    expect(p1.lateral).toBeLessThanOrEqual(18);
    expect(p1.latVel).toBeGreaterThanOrEqual(-2.5);
  });

  it('keeps tiny kart grazes smooth instead of snapping sideways at 3+ m/s', () => {
    const sim = new RaceSimulation(DEFAULT_TRACK, () => 0.5);
    sim.startRace([
      { id: 'p1', name: 'A', pilot: 'capy', isHost: true, ready: true },
      { id: 'p2', name: 'B', pilot: 'axol', isHost: false, ready: true },
    ]);
    advancePastCountdown(sim);
    const a = sim.racers.find((r) => r.id === 'p1')!;
    const b = sim.racers.find((r) => r.id === 'p2')!;
    a.s = 250;
    b.s = 250;
    a.lateral = 0;
    b.lateral = 3.05; // tiny graze inside BUMP_RADIUS
    a.altitude = 3;
    b.altitude = 3;
    a.latVel = 0;
    b.latVel = 0;
    sim.step(TICK_DT, new Map([['p1', NEUTRAL_INPUT], ['p2', NEUTRAL_INPUT]]));
    expect(Math.abs(a.latVel)).toBeLessThan(2.5);
    expect(Math.abs(b.latVel)).toBeLessThan(2.5);
  });

  it('sweeps along [prevS, s] so high-speed Turbo Pepper never tunnels through rings', () => {
    const sim = new RaceSimulation(DEFAULT_TRACK, () => 0.5);
    sim.startRace(solo);
    advancePastCountdown(sim);
    const p1 = sim.racers.find((r) => r.id === 'p1')!;
    const ring = DEFAULT_TRACK.rings[0]!;
    // Position just behind ring at max pepper speed so a single tick jumps cleanly across ring.s
    p1.s = DEFAULT_TRACK.wrapS(ring.s - 3.0);
    p1.lateral = ring.lateral;
    p1.altitude = ring.altitude;
    p1.pepperTimer = 2.0;
    p1.speed = 130;
    const evs = sim.step(TICK_DT, new Map([['p1', NEUTRAL_INPUT]]));
    expect(evs.some((e) => e.kind === 'ring' && e.racerId === 'p1')).toBe(true);
  });
});
