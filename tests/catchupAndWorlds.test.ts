import { describe, expect, it } from 'vitest';
import { TICK_DT, START_GHOST_SEC, BASE_CRUISE_SPEED } from '../src/shared/constants.js';
import { RaceSimulation, NEUTRAL_INPUT } from '../src/shared/simulation.js';
import { DEFAULT_TRACK } from '../src/shared/track.js';
import { WORLD_IDS, WORLDS, getWorldTrack, getWorldHazards, validateWorldId } from '../src/shared/worlds.js';
import { parseClientMessage } from '../src/shared/protocol.js';
import type { PlayerInput } from '../src/shared/types.js';

const human = (id: string, i = 0) => ({ id, name: id, pilot: 'capy' as const, isHost: i === 0, ready: true });

function pastCountdown(sim: RaceSimulation): void {
  for (let i = 0; i < 20 * 4 && sim.phase === 'countdown'; i++) sim.step(TICK_DT, new Map());
}

describe('v22 world registry', () => {
  it('registers the classic world plus at least 4 new distinct worlds', () => {
    expect(WORLD_IDS.length).toBeGreaterThanOrEqual(5);
    expect(WORLD_IDS[0]).toBe('sunset');
    const signatures = new Set<string>();
    for (const id of WORLD_IDS) {
      const t = getWorldTrack(id);
      expect(t.length).toBeGreaterThan(1200);
      signatures.add(WORLDS[id].controlPoints.map((p) => `${p.x},${p.y},${p.z}`).join('|'));
    }
    expect(signatures.size).toBe(WORLD_IDS.length);
  });

  it('keeps every world loop free of self-intersections (corridor clearance)', () => {
    for (const id of WORLD_IDS) {
      const t = getWorldTrack(id);
      const f = t.frames;
      const n = f.length;
      let minSep = Infinity;
      for (let i = 0; i < n; i += 2) {
        for (let j = i + 1; j < n; j += 2) {
          const ds = Math.min(j - i, n - (j - i)) * (t.length / n);
          if (ds < 80) continue;
          const a = f[i]!.pos;
          const b = f[j]!.pos;
          minSep = Math.min(minSep, Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z));
        }
      }
      expect(minSep, id).toBeGreaterThan(50);
    }
  });

  it('gives each new world its own hazard type and none to the classic world', () => {
    expect(getWorldHazards('sunset')).toHaveLength(0);
    const kinds = new Set<string>();
    for (const id of WORLD_IDS.filter((w) => w !== 'sunset')) {
      const hz = getWorldHazards(id);
      expect(hz.length).toBeGreaterThanOrEqual(4);
      kinds.add(hz[0]!.kind);
      const L = getWorldTrack(id).length;
      for (const h of hz) expect(h.s).toBeLessThan(L);
    }
    expect(kinds.size).toBe(4);
  });

  it('validates world ids from clients strictly', () => {
    expect(validateWorldId('neon')).toBe('neon');
    expect(validateWorldId('mars')).toBeNull();
    expect(validateWorldId(3)).toBeNull();
    const ok = parseClientMessage(JSON.stringify({ type: 'set_world', worldId: 'aurora' }));
    expect(ok.ok && ok.msg.type === 'set_world' && ok.msg.worldId).toBe('aurora');
    const bad = parseClientMessage(JSON.stringify({ type: 'set_world', worldId: '<script>' }));
    expect(bad.ok).toBe(false);
    const create = parseClientMessage(JSON.stringify({ type: 'create_room', name: 'A', pilot: 'capy', quickPlay: true, worldId: 'ruins' }));
    expect(create.ok && create.msg.type === 'create_room' && create.msg.worldId).toBe('ruins');
    const createBad = parseClientMessage(JSON.stringify({ type: 'create_room', name: 'A', pilot: 'capy', worldId: 'nope' }));
    expect(createBad.ok && createBad.msg.type === 'create_room' && createBad.msg.worldId).toBeUndefined();
  });

  it('runs a full bot race on every world with finite bounded state', () => {
    for (const id of WORLD_IDS) {
      const sim = new RaceSimulation(getWorldTrack(id), () => 0.5, id);
      sim.startRace([human('p1')]);
      expect(sim.toSnapshot([]).worldId).toBe(id);
      pastCountdown(sim);
      for (let i = 0; i < 20 * 60 && sim.phase === 'racing'; i++) {
        sim.step(TICK_DT, new Map([['p1', { ...NEUTRAL_INPUT, steer: 0.2 }]]));
        for (const r of sim.racers) {
          expect(Number.isFinite(r.s) && Number.isFinite(r.speed)).toBe(true);
          expect(Math.abs(r.lateral)).toBeLessThanOrEqual(18);
        }
      }
    }
  });
});

describe('v22 catch-up and start clarity', () => {
  it('uses a wider staggered grid and reports the start grace window', () => {
    const sim = new RaceSimulation(DEFAULT_TRACK, () => 0.5);
    sim.startRace([human('p1')]);
    const rows = new Set(sim.racers.map((r) => Math.round(r.s * 10)));
    expect(rows.size).toBe(3);
    const cols = sim.racers.filter((r) => Math.round(r.s * 10) === [...rows][0]).map((r) => r.lateral);
    expect(Math.abs(cols[0]! - cols[1]!)).toBeGreaterThan(10);
    pastCountdown(sim);
    expect(sim.isStartGraceActive()).toBe(true);
    expect(sim.toSnapshot([]).startGrace).toBe(true);
    for (let i = 0; i < Math.ceil((START_GHOST_SEC + 0.2) / TICK_DT); i++) sim.step(TICK_DT, new Map());
    expect(sim.isStartGraceActive()).toBe(false);
  });

  it('does not knock karts sideways during the start grace, but bumps normally afterwards', () => {
    const run = (afterGrace: boolean) => {
      const sim = new RaceSimulation(DEFAULT_TRACK, () => 0.5);
      sim.startRace([human('p1'), human('p2', 1)]);
      pastCountdown(sim);
      if (afterGrace) {
        for (let i = 0; i < Math.ceil((START_GHOST_SEC + 0.2) / TICK_DT); i++) sim.step(TICK_DT, new Map());
      }
      const a = sim.racers.find((r) => r.id === 'p1')!;
      const b = sim.racers.find((r) => r.id === 'p2')!;
      a.lateral = 0;
      b.lateral = 0.5;
      a.altitude = 3;
      b.altitude = 3;
      b.s = a.s;
      a.latVel = 0;
      b.latVel = 0;
      sim.step(TICK_DT, new Map([['p1', NEUTRAL_INPUT], ['p2', NEUTRAL_INPUT]]));
      return Math.max(Math.abs(a.latVel), Math.abs(b.latVel));
    };
    expect(run(false)).toBeLessThan(0.01);
    expect(run(true)).toBeGreaterThan(0.5);
  });

  it('gives trailing racers a bounded catch-up bonus and eases off a runaway leader', () => {
    const sim = new RaceSimulation(DEFAULT_TRACK, () => 0.5);
    sim.startRace([human('p1')]);
    pastCountdown(sim);
    const L = DEFAULT_TRACK.length;
    const leader = sim.racers[0]!;
    const tail = sim.racers[5]!;
    for (const r of sim.racers) {
      r.lap = 1;
      r.s = 500;
    }
    leader.s = 900;
    for (const r of sim.racers) r.totalProgress = r.s;
    tail.s = 500;
    tail.totalProgress = 500;
    sim['updateRankings']();
    const tailBonus = sim.computeCatchUpBonus(tail);
    expect(tailBonus).toBeGreaterThan(2);
    expect(tailBonus).toBeLessThanOrEqual(12);
    const leadBonus = sim.computeCatchUpBonus(leader);
    expect(leadBonus).toBeLessThan(0);
    expect(leadBonus).toBeGreaterThanOrEqual(-4);
    void L;
  });

  it('detects slipstream when tucked behind another racer', () => {
    const sim = new RaceSimulation(DEFAULT_TRACK, () => 0.5);
    sim.startRace([human('p1')]);
    pastCountdown(sim);
    const a = sim.racers[0]!;
    const b = sim.racers[1]!;
    for (const r of sim.racers) {
      r.s = 100;
      r.lateral = 12;
    }
    a.s = 300;
    a.lateral = 0;
    b.s = 300 + 15;
    b.lateral = 0.5;
    expect(sim.isDrafting(a)).toBe(true);
    a.lateral = 10;
    expect(sim.isDrafting(a)).toBe(false);
  });

  it('recovers a racer stuck slow: recentres, restores cruise speed and emits recover', () => {
    const sim = new RaceSimulation(DEFAULT_TRACK, () => 0.5);
    sim.startRace([human('p1')]);
    pastCountdown(sim);
    for (let i = 0; i < Math.ceil((START_GHOST_SEC + 0.2) / TICK_DT); i++) sim.step(TICK_DT, new Map());
    const p1 = sim.racers.find((r) => r.id === 'p1')!;
    let recovered = false;
    for (let i = 0; i < 20 * 4 && !recovered; i++) {
      p1.stunTimer = 5; // held spun-out
      p1.lateral = 16;
      const ev = sim.step(TICK_DT, new Map<string, PlayerInput>([['p1', NEUTRAL_INPUT]]));
      if (ev.some((e) => e.kind === 'recover' && e.racerId === 'p1')) recovered = true;
    }
    expect(recovered).toBe(true);
    expect(Math.abs(p1.lateral)).toBeLessThanOrEqual(6);
    expect(p1.speed).toBeGreaterThanOrEqual(BASE_CRUISE_SPEED * 0.9);
  });
});
