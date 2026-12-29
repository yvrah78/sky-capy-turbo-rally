import type http from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocket, WebSocketServer } from 'ws';
import {
  MAX_ACTIVE_ROOMS,
  MAX_PLAYERS_PER_ROOM,
  MAX_WS_PAYLOAD_BYTES,
  TICK_DT,
  TICK_RATE_HZ,
} from '../shared/constants.js';
import { parseClientMessage } from '../shared/protocol.js';
import { NEUTRAL_INPUT, RaceSimulation } from '../shared/simulation.js';
import { DEFAULT_WORLD_ID, getWorldTrack, type WorldId } from '../shared/worlds.js';
import type {
  ClientMessage,
  PilotId,
  PlayerInput,
  RoomStatePayload,
  ServerMessage,
} from '../shared/types.js';
import { TokenBucketRateLimiter } from './rateLimiter.js';
import { generatePlayerId, generateRoomCode } from './roomCode.js';

interface ConnectedClient {
  id: string;
  ws: WebSocket;
  roomCode: string | null;
  name: string;
  pilot: PilotId;
  ready: boolean;
  input: PlayerInput;
  limiter: TokenBucketRateLimiter;
  /** Dedicated limit: every world change makes all clients rebuild their 3D scene. */
  worldLimiter: TokenBucketRateLimiter;
}

interface GameRoom {
  code: string;
  hostId: string;
  clients: Map<string, ConnectedClient>;
  sim: RaceSimulation;
  worldId: WorldId;
  tickTimer: NodeJS.Timeout | null;
  lastActiveMs: number;
}

export interface RoomManagerOptions {
  maxRooms?: number;
  idleTimeoutMs?: number;
  rateLimitCapacity?: number;
  rateLimitRefillPerSec?: number;
}

/**
 * Validates WebSocket upgrade Origin header.
 * Allows exact same-origin requests, optional ALLOWED_ORIGINS env entries,
 * and localhost/127.0.0.1 development origins. Rejects mismatched cross-origin requests.
 */
export function isAllowedWsOrigin(
  originHeader: string | undefined,
  hostHeader: string | undefined,
  allowedOriginsEnv: string | undefined = process.env.ALLOWED_ORIGINS,
): boolean {
  // Non-browser local/health clients may omit Origin
  if (!originHeader) return true;

  let parsedOrigin: URL;
  try {
    parsedOrigin = new URL(originHeader);
  } catch {
    return false;
  }

  if (parsedOrigin.protocol !== 'http:' && parsedOrigin.protocol !== 'https:') {
    return false;
  }

  // Exact same-origin check against Host header
  if (hostHeader && parsedOrigin.host.toLowerCase() === hostHeader.toLowerCase()) {
    return true;
  }

  // Optional comma-separated ALLOWED_ORIGINS env var (e.g., Render custom domains)
  if (allowedOriginsEnv) {
    const allowed = allowedOriginsEnv
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    for (const entry of allowed) {
      try {
        if (new URL(entry).origin.toLowerCase() === parsedOrigin.origin.toLowerCase()) {
          return true;
        }
      } catch {
        // Ignore malformed entries in env
      }
    }
  }

  // Allow localhost / 127.0.0.1 dev origins (e.g. Vite dev server on :5173 -> server :3000)
  const hostname = parsedOrigin.hostname.toLowerCase();
  if (hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]') {
    const reqHostname = (hostHeader ?? '').split(':')[0]?.toLowerCase();
    if (!reqHostname || reqHostname === 'localhost' || reqHostname === '127.0.0.1') {
      return true;
    }
  }

  return false;
}

export class RoomManager {
  readonly wss: WebSocketServer;
  private readonly rooms = new Map<string, GameRoom>();
  private readonly clients = new Map<string, ConnectedClient>();
  private readonly maxRooms: number;
  private readonly idleTimeoutMs: number;
  private readonly rateLimitCapacity: number;
  private readonly rateLimitRefillPerSec: number;
  private readonly cleanupInterval: NodeJS.Timeout;

  constructor(options: RoomManagerOptions = {}) {
    this.maxRooms = options.maxRooms ?? MAX_ACTIVE_ROOMS;
    this.idleTimeoutMs = options.idleTimeoutMs ?? 15 * 60 * 1000;
    this.rateLimitCapacity = options.rateLimitCapacity ?? 65;
    this.rateLimitRefillPerSec = options.rateLimitRefillPerSec ?? 38;

    this.wss = new WebSocketServer({
      noServer: true,
      maxPayload: MAX_WS_PAYLOAD_BYTES,
    });

    this.wss.on('connection', (ws) => this.handleConnection(ws));
    this.cleanupInterval = setInterval(() => this.sweepIdleRooms(), 30_000);
    this.cleanupInterval.unref?.();
  }

  attachToServer(server: http.Server): void {
    server.on('upgrade', (req: http.IncomingMessage, socket: Duplex, head: Buffer) => {
      const rawUrl = req.url ?? '/';
      const pathname = rawUrl.split('?')[0];
      if (pathname !== '/ws') {
        socket.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return;
      }

      if (!isAllowedWsOrigin(req.headers.origin, req.headers.host)) {
        socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return;
      }

      this.wss.handleUpgrade(req, socket, head, (ws) => {
        this.wss.emit('connection', ws, req);
      });
    });
  }

  getRoomCount(): number {
    return this.rooms.size;
  }

  getRoomCodes(): string[] {
    return [...this.rooms.keys()];
  }

  close(): void {
    clearInterval(this.cleanupInterval);
    for (const room of this.rooms.values()) {
      if (room.tickTimer) {
        clearInterval(room.tickTimer);
        room.tickTimer = null;
      }
    }
    this.rooms.clear();
    for (const client of this.clients.values()) {
      try {
        client.ws.close(1001, 'Server shutting down');
      } catch {
        // ignore
      }
    }
    this.clients.clear();
    this.wss.close();
  }

  private handleConnection(ws: WebSocket): void {
    const id = generatePlayerId();
    const client: ConnectedClient = {
      id,
      ws,
      roomCode: null,
      name: 'Sky Pilot',
      pilot: 'capy',
      ready: false,
      input: { ...NEUTRAL_INPUT },
      limiter: new TokenBucketRateLimiter({
        capacity: this.rateLimitCapacity,
        refillPerSec: this.rateLimitRefillPerSec,
        maxViolations: 10,
      }),
      worldLimiter: new TokenBucketRateLimiter({ capacity: 5, refillPerSec: 1, maxViolations: 10 }),
    };
    this.clients.set(id, client);
    this.send(ws, { type: 'welcome', playerId: id });

    ws.on('message', (data) => {
      const rate = client.limiter.consume(1);
      if (!rate.allowed) {
        this.send(ws, { type: 'error', code: 'RATE_LIMITED', message: 'Too many messages' });
        if (rate.shouldDisconnect) {
          ws.close(1008, 'Rate limit exceeded');
        }
        return;
      }

      const raw =
        typeof data === 'string'
          ? data
          : Buffer.isBuffer(data)
            ? data
            : Array.isArray(data)
              ? Buffer.concat(data)
              : Buffer.from(data);

      const parsed = parseClientMessage(raw);
      if (!parsed.ok) {
        this.send(ws, { type: 'error', code: 'INVALID_MESSAGE', message: parsed.error });
        return;
      }

      this.handleMessage(client, parsed.msg);
    });

    ws.on('close', () => {
      this.leaveCurrentRoom(client);
      this.clients.delete(client.id);
    });

    ws.on('error', () => {
      this.leaveCurrentRoom(client);
      this.clients.delete(client.id);
    });
  }

  private handleMessage(client: ConnectedClient, msg: ClientMessage): void {
    switch (msg.type) {
      case 'ping':
        this.send(client.ws, { type: 'pong', t: msg.t, serverTime: Date.now() });
        return;

      case 'create_room': {
        this.leaveCurrentRoom(client);
        if (this.rooms.size >= this.maxRooms) {
          this.send(client.ws, {
            type: 'error',
            code: 'ROOM_LIMIT',
            message: 'Server room capacity reached. Try again shortly.',
          });
          return;
        }
        const code = generateRoomCode(new Set(this.rooms.keys()));
        client.name = msg.name;
        client.pilot = msg.pilot;
        client.ready = true;
        client.roomCode = code;
        client.input = { ...NEUTRAL_INPUT };

        const room: GameRoom = {
          code,
          hostId: client.id,
          clients: new Map([[client.id, client]]),
          sim: new RaceSimulation(getWorldTrack(msg.worldId ?? DEFAULT_WORLD_ID), Math.random, msg.worldId ?? DEFAULT_WORLD_ID),
          worldId: msg.worldId ?? DEFAULT_WORLD_ID,
          tickTimer: null,
          lastActiveMs: Date.now(),
        };
        this.rooms.set(code, room);
        this.broadcastRoomState(room);

        if (msg.quickPlay) {
          this.beginRace(room);
        }
        return;
      }

      case 'join_room': {
        this.leaveCurrentRoom(client);
        const room = this.rooms.get(msg.code);
        if (!room) {
          this.send(client.ws, {
            type: 'error',
            code: 'ROOM_NOT_FOUND',
            message: `Room ${msg.code} was not found.`,
          });
          return;
        }
        if (room.clients.size >= MAX_PLAYERS_PER_ROOM) {
          this.send(client.ws, {
            type: 'error',
            code: 'ROOM_FULL',
            message: 'That room is already full (8/8).',
          });
          return;
        }
        if (room.sim.phase !== 'lobby' && room.sim.phase !== 'finished') {
          this.send(client.ws, {
            type: 'error',
            code: 'RACE_IN_PROGRESS',
            message: 'Race is currently in progress. Wait for the rematch!',
          });
          return;
        }
        client.name = msg.name;
        client.pilot = msg.pilot;
        client.ready = false;
        client.roomCode = room.code;
        client.input = { ...NEUTRAL_INPUT };
        room.clients.set(client.id, client);
        room.lastActiveMs = Date.now();
        this.broadcastRoomState(room);
        return;
      }

      case 'update_profile': {
        if (msg.name !== undefined) client.name = msg.name;
        if (msg.pilot !== undefined) client.pilot = msg.pilot;
        const room = client.roomCode ? this.rooms.get(client.roomCode) : undefined;
        if (room && room.sim.phase === 'lobby') {
          room.lastActiveMs = Date.now();
          this.broadcastRoomState(room);
        }
        return;
      }

      case 'set_ready': {
        const room = client.roomCode ? this.rooms.get(client.roomCode) : undefined;
        if (!room || room.sim.phase !== 'lobby') return;
        client.ready = msg.ready;
        room.lastActiveMs = Date.now();
        this.broadcastRoomState(room);
        return;
      }

      case 'set_world': {
        const room = client.roomCode ? this.rooms.get(client.roomCode) : undefined;
        if (!room) return;
        const worldRate = client.worldLimiter.consume(1);
        if (!worldRate.allowed) {
          this.send(client.ws, { type: 'error', code: 'RATE_LIMITED', message: 'Too many world changes' });
          if (worldRate.shouldDisconnect) client.ws.close(1008, 'Rate limit exceeded');
          return;
        }
        if (room.hostId !== client.id) {
          this.send(client.ws, {
            type: 'error',
            code: 'NOT_HOST',
            message: 'Only the room host can choose the world.',
          });
          return;
        }
        if (room.sim.phase !== 'lobby' && room.sim.phase !== 'finished') return;
        if (room.worldId !== msg.worldId) {
          room.worldId = msg.worldId;
          // Only rebuild in the lobby. On the podium the finished results must stay intact;
          // beginRace() rebuilds the simulation for the new world when the rematch starts.
          if (room.sim.phase === 'lobby') {
            room.sim = new RaceSimulation(getWorldTrack(room.worldId), Math.random, room.worldId);
          }
        }
        room.lastActiveMs = Date.now();
        this.broadcastRoomState(room);
        return;
      }

      case 'start_race': {
        const room = client.roomCode ? this.rooms.get(client.roomCode) : undefined;
        if (!room) return;
        if (room.hostId !== client.id) {
          this.send(client.ws, {
            type: 'error',
            code: 'NOT_HOST',
            message: 'Only the room host can start the race.',
          });
          return;
        }
        if (room.sim.phase !== 'lobby' && room.sim.phase !== 'finished') return;
        this.beginRace(room);
        return;
      }

      case 'rematch': {
        const room = client.roomCode ? this.rooms.get(client.roomCode) : undefined;
        if (!room || room.sim.phase !== 'finished') return;
        this.beginRace(room);
        return;
      }

      case 'leave_room': {
        this.leaveCurrentRoom(client);
        return;
      }

      case 'input': {
        if (!client.roomCode) return;
        const room = this.rooms.get(client.roomCode);
        if (!room) return;
        // Sticky latch one-shot actions (roll, useItem) between 20Hz ticks so taps never drop!
        const prev = client.input;
        client.input = {
          ...msg.input,
          roll: msg.input.roll || prev.roll,
          useItem: msg.input.useItem || prev.useItem,
        };
        room.lastActiveMs = Date.now();
        return;
      }
    }
  }

  private beginRace(room: GameRoom): void {
    if (room.tickTimer) {
      clearInterval(room.tickTimer);
      room.tickTimer = null;
    }

    const participants = [...room.clients.values()].map((c) => {
      c.input = { ...NEUTRAL_INPUT };
      return {
        id: c.id,
        name: c.name,
        pilot: c.pilot,
        isHost: c.id === room.hostId,
        ready: c.ready,
      };
    });

    if (room.sim.worldId !== room.worldId) {
      room.sim = new RaceSimulation(getWorldTrack(room.worldId), Math.random, room.worldId);
    }
    const initialEvents = room.sim.startRace(participants);
    room.lastActiveMs = Date.now();
    this.broadcastRoomState(room);
    this.broadcast(room, { type: 'snapshot', snapshot: room.sim.toSnapshot(initialEvents) });

    room.tickTimer = setInterval(() => {
      this.tickRoom(room);
    }, Math.round(1000 / TICK_RATE_HZ));
    room.tickTimer.unref?.();
  }

  private tickRoom(room: GameRoom): void {
    if (room.clients.size === 0) {
      this.destroyRoom(room);
      return;
    }

    const inputMap = new Map<string, PlayerInput>();
    for (const c of room.clients.values()) {
      inputMap.set(c.id, { ...c.input });
      // Clear latched one-shot action flags after simulation consumes them
      c.input.roll = false;
      c.input.useItem = false;
    }

    const prevPhase = room.sim.phase;
    const events = room.sim.step(TICK_DT, inputMap);
    const snapshot = room.sim.toSnapshot(events);
    this.broadcast(room, { type: 'snapshot', snapshot });

    if (room.sim.phase !== prevPhase) {
      this.broadcastRoomState(room);
    }

    if (room.sim.phase === 'finished' && room.tickTimer) {
      clearInterval(room.tickTimer);
      room.tickTimer = null;
      room.lastActiveMs = Date.now();
    }
  }

  private leaveCurrentRoom(client: ConnectedClient): void {
    const code = client.roomCode;
    if (!code) return;
    client.roomCode = null;
    client.ready = false;

    const room = this.rooms.get(code);
    if (!room) return;

    room.clients.delete(client.id);
    room.sim.removeHuman(client.id);

    if (room.clients.size === 0) {
      this.destroyRoom(room);
      return;
    }

    // Reassign host cleanly if host departed
    if (room.hostId === client.id) {
      const nextHost = room.clients.values().next().value;
      if (nextHost) {
        room.hostId = nextHost.id;
        nextHost.ready = true;
      }
    }

    room.lastActiveMs = Date.now();
    this.broadcastRoomState(room);
  }

  private destroyRoom(room: GameRoom): void {
    if (room.tickTimer) {
      clearInterval(room.tickTimer);
      room.tickTimer = null;
    }
    this.rooms.delete(room.code);
  }

  private sweepIdleRooms(): void {
    const now = Date.now();
    for (const room of this.rooms.values()) {
      if (room.clients.size === 0 || now - room.lastActiveMs > this.idleTimeoutMs) {
        for (const c of room.clients.values()) {
          c.roomCode = null;
          this.send(c.ws, {
            type: 'error',
            code: 'ROOM_CLOSED',
            message: 'Room closed due to inactivity.',
          });
        }
        this.destroyRoom(room);
      }
    }
  }

  private buildRoomPayload(room: GameRoom): RoomStatePayload {
    return {
      code: room.code,
      worldId: room.worldId,
      phase: room.sim.phase,
      hostId: room.hostId,
      maxPlayers: MAX_PLAYERS_PER_ROOM,
      countdownSec: Math.ceil(room.sim.countdownTimer),
      players: [...room.clients.values()].map((c) => ({
        id: c.id,
        name: c.name,
        pilot: c.pilot,
        isHost: c.id === room.hostId,
        ready: c.ready,
        isBot: false,
      })),
    };
  }

  private broadcastRoomState(room: GameRoom): void {
    this.broadcast(room, { type: 'room_state', room: this.buildRoomPayload(room) });
  }

  private broadcast(room: GameRoom, msg: ServerMessage): void {
    const encoded = JSON.stringify(msg);
    for (const c of room.clients.values()) {
      if (c.ws.readyState === WebSocket.OPEN) {
        c.ws.send(encoded);
      }
    }
  }

  private send(ws: WebSocket, msg: ServerMessage): void {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }
}
