import http from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { RoomManager } from '../src/server/roomManager.js';
import { TICK_DT, TOTAL_LAPS } from '../src/shared/constants.js';
import { NEUTRAL_INPUT, RaceSimulation } from '../src/shared/simulation.js';
import { DEFAULT_TRACK } from '../src/shared/track.js';
import type { PlayerInput, ServerMessage } from '../src/shared/types.js';

describe('Rematch reset (simulation)', () => {
  it('startRace fully resets race state for a clean rematch', () => {
    const sim = new RaceSimulation(DEFAULT_TRACK, () => 0.5);
    const humans = [{ id: 'p1', name: 'Host', pilot: 'capy' as const, isHost: true, ready: true }];
    sim.startRace(humans);
    for (let i = 0; i < 80 && sim.phase === 'countdown'; i++) sim.step(TICK_DT, new Map());
    const p1 = sim.racers.find((r) => r.id === 'p1')!;
    const L = DEFAULT_TRACK.length;
    p1.item = 'jam';
    p1.ringCombo = 4;
    p1.driftCharge = 2;
    sim.hazards.push({ id: 'jam-x', kind: 'jam', ownerId: 'p1', s: 10, lateral: 0, altitude: 3, radius: 4, ttl: 10 });
    sim.crateCooldowns[0] = 3;
    for (let lapCross = 0; lapCross <= TOTAL_LAPS; lapCross++) {
      p1.s = L - 2;
      p1.speed = 80;
      sim.step(TICK_DT, new Map<string, PlayerInput>([['p1', NEUTRAL_INPUT]]));
    }
    expect(sim.phase).toBe('finished');

    sim.startRace(humans);
    expect(sim.phase).toBe('countdown');
    expect(sim.raceElapsedMs).toBe(0);
    expect(sim.projectiles).toHaveLength(0);
    expect(sim.hazards).toHaveLength(0);
    expect(sim.crateCooldowns.every((c) => c === 0)).toBe(true);
    expect(sim.racers).toHaveLength(6);
    for (const r of sim.racers) {
      expect(r.finished).toBe(false);
      expect(r.finishTimeMs).toBeNull();
      expect(r.lap).toBe(0);
      expect(r.item).toBeNull();
      expect(r.ringCombo).toBe(0);
      expect(r.driftCharge).toBe(0);
      expect(r.driftTier).toBe(0);
      expect(r.speed).toBe(0);
    }
  });
});

function client(url: string) {
  const ws = new WebSocket(url);
  const queue: ServerMessage[] = [];
  const waiters: Array<(m: ServerMessage) => void> = [];
  ws.on('message', (d) => {
    const m = JSON.parse(d.toString('utf8')) as ServerMessage;
    const w = waiters.shift();
    if (w) w(m);
    else queue.push(m);
  });
  const next = (): Promise<ServerMessage> =>
    queue.length ? Promise.resolve(queue.shift()!) : new Promise((res, rej) => {
      const t = setTimeout(() => rej(new Error('timeout')), 4000);
      waiters.push((m) => { clearTimeout(t); res(m); });
    });
  const waitUntil = async <T extends ServerMessage['type']>(
    type: T,
    pred?: (m: Extract<ServerMessage, { type: T }>) => boolean,
  ): Promise<Extract<ServerMessage, { type: T }>> => {
    for (let i = 0; i < 400; i++) {
      const m = await next();
      if (m.type === type) {
        const tm = m as Extract<ServerMessage, { type: T }>;
        if (!pred || pred(tm)) return tm;
      }
    }
    throw new Error('missing ' + type);
  };
  return { ws, waitUntil };
}

describe('Rematch over WebSocket in the same room', () => {
  let server: http.Server | null = null;
  let manager: RoomManager | null = null;
  afterEach(async () => {
    manager?.close();
    manager = null;
    if (server) await new Promise<void>((res) => server!.close(() => res()));
    server = null;
  });

  it('lets the host restart from finished via start_race and via rematch, keeping the same room code', async () => {
    server = http.createServer();
    manager = new RoomManager({ maxRooms: 3 });
    manager.attachToServer(server);
    const port = await new Promise<number>((res) => {
      server!.listen(0, '127.0.0.1', () => {
        const a = server!.address();
        res(typeof a === 'object' && a ? a.port : 0);
      });
    });
    const c = client('ws://127.0.0.1:' + port + '/ws');
    await c.waitUntil('welcome');
    c.ws.send(JSON.stringify({ type: 'create_room', name: 'Host', pilot: 'capy', quickPlay: true }));
    const rs = await c.waitUntil('room_state');
    const code = rs.room.code;
    expect(manager.getRoomCount()).toBe(1);

    await c.waitUntil('snapshot', (m) => m.snapshot.phase === 'racing');

    // Force the room's authoritative sim into 'finished' (white-box) to exercise the rematch path.
    const rooms = (manager as unknown as { rooms: Map<string, { sim: RaceSimulation }> }).rooms;
    const finishRoom = () => {
      const room = rooms.get(code)!;
      for (const r of room.sim.racers) {
        r.finished = true;
        r.finishTimeMs = r.finishTimeMs ?? 1000;
      }
      room.sim.phase = 'finished';
    };

    finishRoom();
    // Rematch from finished by the host -> countdown again, same room code, fresh racers
    c.ws.send(JSON.stringify({ type: 'rematch' }));
    const re1 = await c.waitUntil('room_state', (m) => m.room.phase === 'countdown');
    expect(re1.room.code).toBe(code);
    const snap1 = await c.waitUntil(
      'snapshot',
      (m) => m.snapshot.phase === 'countdown' && m.snapshot.racers.every((r) => !r.finished),
    );
    expect(snap1.snapshot.raceElapsedMs).toBe(0);
    expect(snap1.snapshot.racers).toHaveLength(6);
    expect(snap1.snapshot.projectiles).toHaveLength(0);
    expect(snap1.snapshot.hazards).toHaveLength(0);

    // Host can also restart from finished via start_race
    await c.waitUntil('snapshot', (m) => m.snapshot.phase === 'racing');
    finishRoom();
    c.ws.send(JSON.stringify({ type: 'start_race' }));
    const re2 = await c.waitUntil('room_state', (m) => m.room.phase === 'countdown');
    expect(re2.room.code).toBe(code);
    expect(manager.getRoomCount()).toBe(1);
    expect(manager.getRoomCodes()).toEqual([code]);
    c.ws.close();
  }, 15000);
});
