import http from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { isAllowedWsOrigin, RoomManager } from '../src/server/roomManager.js';
import type { ServerMessage } from '../src/shared/types.js';

function createWsClient(url: string, headers: Record<string, string> = {}) {
  const ws = new WebSocket(url, { headers });
  const queue: ServerMessage[] = [];
  const waiters: Array<(msg: ServerMessage) => void> = [];

  ws.on('message', (data) => {
    const parsed = JSON.parse(data.toString('utf8')) as ServerMessage;
    const w = waiters.shift();
    if (w) w(parsed);
    else queue.push(parsed);
  });

  const nextMsg = (timeoutMs = 3000): Promise<ServerMessage> => {
    if (queue.length > 0) return Promise.resolve(queue.shift()!);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('WS message timeout')), timeoutMs);
      waiters.push((m) => {
        clearTimeout(timer);
        resolve(m);
      });
    });
  };

  const waitUntil = async <T extends ServerMessage['type']>(
    type: T,
    predicate?: (m: Extract<ServerMessage, { type: T }>) => boolean,
  ): Promise<Extract<ServerMessage, { type: T }>> => {
    for (let i = 0; i < 40; i++) {
      const m = await nextMsg();
      if (m.type === type) {
        const typed = m as Extract<ServerMessage, { type: T }>;
        if (!predicate || predicate(typed)) return typed;
      }
    }
    throw new Error(`Did not receive expected WS message ${type}`);
  };

  return { ws, nextMsg, waitUntil };
}

describe('RoomManager WebSocket lifecycle & security', () => {
  let server: http.Server | null = null;
  let manager: RoomManager | null = null;

  afterEach(async () => {
    manager?.close();
    manager = null;
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
      server = null;
    }
  });

  it('validates WebSocket Origin header (same-origin, localhost dev, ALLOWED_ORIGINS, rejects cross-origin)', () => {
    expect(isAllowedWsOrigin('https://skycapy.onrender.com', 'skycapy.onrender.com', '')).toBe(
      true,
    );
    expect(isAllowedWsOrigin('http://localhost:5173', '127.0.0.1:3000', '')).toBe(true);
    expect(
      isAllowedWsOrigin(
        'https://play.skycapy.gg',
        'skycapy.onrender.com',
        'https://play.skycapy.gg, https://beta.skycapy.gg',
      ),
    ).toBe(true);
    expect(isAllowedWsOrigin('https://evil.attacker.example', 'skycapy.onrender.com', '')).toBe(
      false,
    );
    expect(isAllowedWsOrigin('javascript:alert(1)', 'localhost:3000', '')).toBe(false);
  });

  it('handles 2-player room creation, join, ready toggle, race start, snapshots, and host transfer', async () => {
    server = http.createServer();
    manager = new RoomManager({ maxRooms: 3 });
    manager.attachToServer(server);

    const port = await new Promise<number>((resolve) => {
      server!.listen(0, '127.0.0.1', () => {
        const addr = server!.address();
        resolve(typeof addr === 'object' && addr ? addr.port : 0);
      });
    });

    const wsUrl = `ws://127.0.0.1:${port}/ws`;

    // Cross-origin upgrade must be rejected with 403
    await expect(
      new Promise<void>((resolve, reject) => {
        const badWs = new WebSocket(wsUrl, { headers: { Origin: 'https://evil.example' } });
        badWs.on('open', () => reject(new Error('Should have rejected cross-origin')));
        badWs.on('unexpected-response', (_req, res) => {
          expect(res.statusCode).toBe(403);
          resolve();
        });
        badWs.on('error', () => {});
      }),
    ).resolves.toBeUndefined();

    // Connect two legitimate players
    const c1 = createWsClient(wsUrl, { Origin: `http://127.0.0.1:${port}` });
    const c2 = createWsClient(wsUrl, { Origin: `http://127.0.0.1:${port}` });

    const w1 = await c1.waitUntil('welcome');
    const w2 = await c2.waitUntil('welcome');
    expect(w1.playerId).not.toBe(w2.playerId);

    // Player 1 creates a room
    c1.ws.send(JSON.stringify({ type: 'create_room', name: '<b>CapyHost</b>', pilot: 'capy' }));
    const r1 = await c1.waitUntil('room_state');
    const roomCode = r1.room.code;
    expect(r1.room.players[0]!.name).toBe('bCapyHostb'); // HTML angle brackets stripped
    expect(r1.room.hostId).toBe(w1.playerId);

    // Player 2 joins by room code
    c2.ws.send(JSON.stringify({ type: 'join_room', code: roomCode, name: 'AxolMate', pilot: 'axol' }));
    const r2Join = await c2.waitUntil('room_state', (m) => m.room.players.length === 2);
    expect(r2Join.room.players.map((p) => p.name)).toEqual(['bCapyHostb', 'AxolMate']);

    // Non-host cannot start race
    c2.ws.send(JSON.stringify({ type: 'start_race' }));
    const err = await c2.waitUntil('error');
    expect(err.code).toBe('NOT_HOST');

    // Player 2 toggles Ready
    c2.ws.send(JSON.stringify({ type: 'set_ready', ready: true }));
    const r2Ready = await c1.waitUntil(
      'room_state',
      (m) => m.room.players.find((p) => p.id === w2.playerId)?.ready === true,
    );
    expect(r2Ready.room.players).toHaveLength(2);

    // Host starts race -> both receive countdown snapshots with 6 racers (2 humans + 4 bots)
    c1.ws.send(JSON.stringify({ type: 'start_race' }));
    const snap1 = await c1.waitUntil('snapshot');
    const snap2 = await c2.waitUntil('snapshot');
    expect(snap1.snapshot.racers).toHaveLength(6);
    expect(snap2.snapshot.racers).toHaveLength(6);

    // Host disconnects -> Player 2 becomes new host cleanly
    c1.ws.close();
    const afterHostLeft = await c2.waitUntil('room_state', (m) => m.room.hostId === w2.playerId);
    expect(afterHostLeft.room.players).toHaveLength(1);

    // Last player disconnects -> room cleaned up
    c2.ws.close();
    await new Promise((r) => setTimeout(r, 80));
    expect(manager.getRoomCount()).toBe(0);
  });

  it('enforces token-bucket rate limit on message floods and room cap', async () => {
    server = http.createServer();
    manager = new RoomManager({ maxRooms: 1, rateLimitCapacity: 4, rateLimitRefillPerSec: 1 });
    manager.attachToServer(server);

    const port = await new Promise<number>((resolve) => {
      server!.listen(0, '127.0.0.1', () => {
        const addr = server!.address();
        resolve(typeof addr === 'object' && addr ? addr.port : 0);
      });
    });

    const wsUrl = `ws://127.0.0.1:${port}/ws`;
    const c1 = createWsClient(wsUrl);
    const c2 = createWsClient(wsUrl);
    await c1.waitUntil('welcome');
    await c2.waitUntil('welcome');

    // Fill maxRooms = 1
    c1.ws.send(JSON.stringify({ type: 'create_room', name: 'One', pilot: 'capy' }));
    await c1.waitUntil('room_state');

    c2.ws.send(JSON.stringify({ type: 'create_room', name: 'Two', pilot: 'shiba' }));
    const capErr = await c2.waitUntil('error');
    expect(capErr.code).toBe('ROOM_LIMIT');

    // Flood c2 until disconnected with 1008
    const closeCode = await new Promise<number>((resolve) => {
      c2.ws.on('close', (code) => resolve(code));
      for (let i = 0; i < 30; i++) {
        c2.ws.send(JSON.stringify({ type: 'ping', t: i }));
      }
    });
    expect(closeCode).toBe(1008);
    c1.ws.close();
  });
});
