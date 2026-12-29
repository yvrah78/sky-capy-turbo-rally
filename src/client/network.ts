import type { WorldId } from '../shared/worlds.js';
import type {
  ClientMessage,
  PilotId,
  PlayerInput,
  RaceSnapshotPayload,
  RoomStatePayload,
  ServerMessage,
} from '../shared/types.js';

export type ConnectionStatus = 'connecting' | 'connected' | 'reconnecting';

export interface NetworkHandlers {
  onStatus(status: ConnectionStatus): void;
  onWelcome(playerId: string): void;
  onRoomState(room: RoomStatePayload): void;
  onSnapshot(snapshot: RaceSnapshotPayload): void;
  onError(code: string, message: string): void;
}

export class GameNetwork {
  private ws: WebSocket | null = null;
  private handlers: NetworkHandlers;
  private reconnectDelayMs = 1000;
  private reconnectTimer: number | null = null;
  private intentionalClose = false;
  private pendingMessages: ClientMessage[] = [];
  private hasConnectedOnce = false;

  constructor(handlers: NetworkHandlers) {
    this.handlers = handlers;
  }

  connect(): void {
    this.intentionalClose = false;
    this.handlers.onStatus(this.hasConnectedOnce ? 'reconnecting' : 'connecting');

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${proto}//${window.location.host}/ws`;

    try {
      this.ws = new WebSocket(wsUrl);
    } catch {
      this.scheduleReconnect();
      return;
    }

    this.ws.addEventListener('open', () => {
      this.hasConnectedOnce = true;
      this.reconnectDelayMs = 1000;
      this.handlers.onStatus('connected');
      for (const msg of this.pendingMessages) {
        this.send(msg);
      }
      this.pendingMessages = [];
    });

    this.ws.addEventListener('message', (ev) => {
      if (typeof ev.data !== 'string') return;
      let parsed: ServerMessage;
      try {
        parsed = JSON.parse(ev.data) as ServerMessage;
      } catch {
        return;
      }
      switch (parsed.type) {
        case 'welcome':
          this.handlers.onWelcome(parsed.playerId);
          break;
        case 'room_state':
          this.handlers.onRoomState(parsed.room);
          break;
        case 'snapshot':
          this.handlers.onSnapshot(parsed.snapshot);
          break;
        case 'error':
          this.handlers.onError(parsed.code, parsed.message);
          break;
        case 'pong':
          break;
      }
    });

    this.ws.addEventListener('close', () => {
      this.ws = null;
      if (!this.intentionalClose) {
        this.handlers.onStatus('reconnecting');
        this.scheduleReconnect();
      }
    });

    this.ws.addEventListener('error', () => {
      // close event handles reconnect
    });
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer !== null) return;
    const delay = this.reconnectDelayMs;
    this.reconnectDelayMs = Math.min(6000, Math.round(this.reconnectDelayMs * 1.5));
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.intentionalClose) {
        this.connect();
      }
    }, delay);
  }

  send(msg: ClientMessage): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    } else if (msg.type !== 'input' && msg.type !== 'ping') {
      // Queue non-streaming lobby actions while waking up server
      this.pendingMessages = [msg];
    }
  }

  createRoom(name: string, pilot: PilotId, quickPlay = false, worldId?: WorldId): void {
    this.send(worldId ? { type: 'create_room', name, pilot, quickPlay, worldId } : { type: 'create_room', name, pilot, quickPlay });
  }

  setWorld(worldId: WorldId): void {
    this.send({ type: 'set_world', worldId });
  }

  joinRoom(code: string, name: string, pilot: PilotId): void {
    this.send({ type: 'join_room', code, name, pilot });
  }

  updateProfile(name: string, pilot: PilotId): void {
    this.send({ type: 'update_profile', name, pilot });
  }

  setReady(ready: boolean): void {
    this.send({ type: 'set_ready', ready });
  }

  startRace(): void {
    this.send({ type: 'start_race' });
  }

  rematch(): void {
    this.send({ type: 'rematch' });
  }

  leaveRoom(): void {
    this.send({ type: 'leave_room' });
  }

  sendInput(input: PlayerInput): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'input', input }));
    }
  }

  close(): void {
    this.intentionalClose = true;
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.ws?.close();
    this.ws = null;
  }
}
