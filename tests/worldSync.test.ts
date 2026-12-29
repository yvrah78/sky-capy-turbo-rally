import http from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { RoomManager } from '../src/server/roomManager.js';
import type { ServerMessage } from '../src/shared/types.js';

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
  const until = async <T extends ServerMessage['type']>(type: T, pred?: (m: Extract<ServerMessage, { type: T }>) => boolean) => {
    for (let i = 0; i < 400; i++) {
      const m = await next();
      if (m.type === type) {
        const tm = m as Extract<ServerMessage, { type: T }>;
        if (!pred || pred(tm)) return tm;
      }
    }
    throw new Error('missing ' + type);
  };
  const send = (o: unknown) => ws.send(JSON.stringify(o));
  return { ws, until, send };
}

describe('v22 world selection protocol (server authority)', () => {
  let server: http.Server | null = null;
  let manager: RoomManager | null = null;
  afterEach(async () => {
    manager?.close();
    manager = null;
    if (server) await new Promise<void>((r) => server!.close(() => r()));
    server = null;
  });

  async function boot() {
    server = http.createServer();
    manager = new RoomManager();
    manager.attachToServer(server);
    await new Promise<void>((r) => server!.listen(0, '127.0.0.1', () => r()));
    const port = (server.address() as { port: number }).port;
    return `ws://127.0.0.1:${port}/ws`;
  }

  it('syncs the host world to guests, rejects guest changes and invalid ids, locks during the race', async () => {
    const url = await boot();
    const host = client(url);
    const guest = client(url);
    await host.until('welcome');
    await guest.until('welcome');

    host.send({ type: 'create_room', name: 'Host', pilot: 'capy', worldId: 'neon' });
    const created = await host.until('room_state');
    expect(created.room.worldId).toBe('neon');
    const code = created.room.code;

    guest.send({ type: 'join_room', code, name: 'Guest', pilot: 'axol' });
    const joined = await guest.until('room_state', (m) => m.room.players.length === 2);
    expect(joined.room.worldId).toBe('neon');

    host.send({ type: 'set_world', worldId: 'aurora' });
    const synced = await guest.until('room_state', (m) => m.room.worldId === 'aurora');
    expect(synced.room.worldId).toBe('aurora');

    guest.send({ type: 'set_world', worldId: 'volcano' });
    const denied = await guest.until('error');
    expect(denied.code).toBe('NOT_HOST');

    host.send({ type: 'set_world', worldId: '<script>' });
    const invalid = await host.until('error');
    expect(invalid.code).toBe('INVALID_MESSAGE');

    guest.send({ type: 'set_ready', ready: true });
    await host.until('room_state', (m) => m.room.players.every((p) => p.ready));
    host.send({ type: 'start_race' });
    const gCount = await guest.until('room_state', (m) => m.room.phase === 'countdown');
    expect(gCount.room.worldId).toBe('aurora');
    const snap = await guest.until('snapshot');
    expect(snap.snapshot.worldId).toBe('aurora');

    // Host cannot swap the world mid-race
    host.send({ type: 'set_world', worldId: 'ruins' });
    host.send({ type: 'ping', t: 7 });
    await host.until('pong', (m) => m.t === 7);
    const still = await guest.until('snapshot', (m) => m.snapshot.phase === 'racing');
    expect(still.snapshot.worldId).toBe('aurora');

    host.ws.close();
    guest.ws.close();
  });

  it('rate-limits repeated set_world messages from the host', async () => {
    const url = await boot();
    const host = client(url);
    await host.until('welcome');
    host.send({ type: 'create_room', name: 'Host', pilot: 'capy', worldId: 'sunset' });
    await host.until('room_state');
    const ids = ['volcano', 'neon', 'aurora', 'ruins'];
    for (let i = 0; i < 12; i++) host.send({ type: 'set_world', worldId: ids[i % ids.length] });
    const limited = await host.until('error');
    expect(limited.code).toBe('RATE_LIMITED');
    host.send({ type: 'ping', t: 99 });
    await host.until('pong', (m) => m.t === 99);
    host.ws.close();
  });
});
