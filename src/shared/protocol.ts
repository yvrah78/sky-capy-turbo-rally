import {
  MAX_DISPLAY_NAME_LENGTH,
  MAX_WS_PAYLOAD_BYTES,
  PILOT_IDS,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  TRACK_HALF_WIDTH,
  TRACK_MAX_ALTITUDE,
  TRACK_MIN_ALTITUDE,
} from './constants.js';
import { validateWorldId } from './worlds.js';
import type { ClientMessage, PilotId, PlayerInput } from './types.js';

const ROOM_CODE_REGEX = new RegExp(`^[${ROOM_CODE_ALPHABET}]{${ROOM_CODE_LENGTH}}$`);
const ALLOWED_CLIENT_TYPES = new Set([
  'create_room',
  'join_room',
  'update_profile',
  'set_ready',
  'start_race',
  'set_world',
  'rematch',
  'leave_room',
  'input',
  'ping',
]);

export function clampFinite(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

export function sanitizeDisplayName(raw: unknown): string {
  if (typeof raw !== 'string') return 'Sky Pilot';
  // Strip control chars, angle brackets, quotes, backslashes, and unsafe HTML chars
  const cleaned = raw
    .replace(/[\u0000-\u001F\u007F-\u009F]/g, '')
    .replace(/[<>"'`\\/&;]/g, '')
    .replace(/[^\p{L}\p{N}\s._\-!]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_DISPLAY_NAME_LENGTH)
    .trim();

  return cleaned.length > 0 ? cleaned : 'Sky Pilot';
}

export function validateRoomCode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const normalized = raw.trim().toUpperCase();
  return ROOM_CODE_REGEX.test(normalized) ? normalized : null;
}

export function validatePilotId(raw: unknown): PilotId | null {
  if (typeof raw !== 'string') return null;
  return (PILOT_IDS as readonly string[]).includes(raw) ? (raw as PilotId) : null;
}

export interface KinematicSample {
  s: number;
  lateral: number;
  altitude: number;
  headingOffset: number;
  speed: number;
}

/**
 * Clamps any kinematic sample to finite, safe track bounds.
 */
export function clampKinematicBounds(
  raw: Partial<Record<keyof KinematicSample, unknown>>,
  trackLength: number,
): KinematicSample {
  const safeLen = Number.isFinite(trackLength) && trackLength > 0 ? trackLength : 2000;
  const rawS = clampFinite(raw.s, -safeLen, safeLen * 2, 0);
  const s = ((rawS % safeLen) + safeLen) % safeLen;
  return {
    s,
    lateral: clampFinite(raw.lateral, -TRACK_HALF_WIDTH, TRACK_HALF_WIDTH, 0),
    altitude: clampFinite(raw.altitude, TRACK_MIN_ALTITUDE, TRACK_MAX_ALTITUDE, 2.9),
    headingOffset: clampFinite(raw.headingOffset, -Math.PI, Math.PI, 0),
    speed: clampFinite(raw.speed, 0, 160, 0),
  };
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

function validateInput(raw: unknown): PlayerInput | null {
  if (!isPlainObject(raw)) return null;
  if (typeof raw.steer !== 'number' || !Number.isFinite(raw.steer)) return null;
  if (typeof raw.pitch !== 'number' || !Number.isFinite(raw.pitch)) return null;
  if (typeof raw.seq !== 'number' || !Number.isFinite(raw.seq)) return null;

  return {
    seq: Math.max(0, Math.min(1_000_000_000, Math.floor(raw.seq))),
    steer: clampFinite(raw.steer, -1, 1, 0),
    pitch: clampFinite(raw.pitch, -1, 1, 0),
    drift: raw.drift === true,
    fire: raw.fire === true,
    roll: raw.roll === true,
    useItem: raw.useItem === true,
  };
}

export type ParseResult =
  | { ok: true; msg: ClientMessage }
  | { ok: false; error: string };

export function parseClientMessage(rawInput: string | Buffer | ArrayBuffer): ParseResult {
  let text: string;
  if (typeof rawInput === 'string') {
    if (Buffer.byteLength(rawInput, 'utf8') > MAX_WS_PAYLOAD_BYTES) {
      return { ok: false, error: 'Payload too large' };
    }
    text = rawInput;
  } else if (Buffer.isBuffer(rawInput)) {
    if (rawInput.byteLength > MAX_WS_PAYLOAD_BYTES) {
      return { ok: false, error: 'Payload too large' };
    }
    text = rawInput.toString('utf8');
  } else {
    if (rawInput.byteLength > MAX_WS_PAYLOAD_BYTES) {
      return { ok: false, error: 'Payload too large' };
    }
    text = Buffer.from(rawInput).toString('utf8');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, error: 'Malformed JSON' };
  }

  if (!isPlainObject(parsed)) {
    return { ok: false, error: 'Message must be a JSON object' };
  }

  if (
    Object.prototype.hasOwnProperty.call(parsed, '__proto__') ||
    Object.prototype.hasOwnProperty.call(parsed, 'constructor') ||
    Object.prototype.hasOwnProperty.call(parsed, 'prototype')
  ) {
    return { ok: false, error: 'Disallowed key' };
  }

  const type = parsed.type;
  if (typeof type !== 'string' || !ALLOWED_CLIENT_TYPES.has(type)) {
    return { ok: false, error: 'Unknown or disallowed message type' };
  }

  switch (type) {
    case 'create_room': {
      const pilot = validatePilotId(parsed.pilot) ?? 'capy';
      const name = sanitizeDisplayName(parsed.name);
      const quickPlay = parsed.quickPlay === true;
      const worldId = validateWorldId(parsed.worldId);
      return {
        ok: true,
        msg: worldId
          ? { type: 'create_room', name, pilot, quickPlay, worldId }
          : { type: 'create_room', name, pilot, quickPlay },
      };
    }
    case 'join_room': {
      const code = validateRoomCode(parsed.code);
      if (!code) return { ok: false, error: 'Invalid room code' };
      const pilot = validatePilotId(parsed.pilot) ?? 'capy';
      const name = sanitizeDisplayName(parsed.name);
      return { ok: true, msg: { type: 'join_room', code, name, pilot } };
    }
    case 'update_profile': {
      const msg: { type: 'update_profile'; name?: string; pilot?: PilotId } = {
        type: 'update_profile',
      };
      if (parsed.name !== undefined) {
        msg.name = sanitizeDisplayName(parsed.name);
      }
      if (parsed.pilot !== undefined) {
        const pilot = validatePilotId(parsed.pilot);
        if (!pilot) return { ok: false, error: 'Invalid pilot' };
        msg.pilot = pilot;
      }
      return { ok: true, msg };
    }
    case 'set_ready': {
      if (typeof parsed.ready !== 'boolean') {
        return { ok: false, error: 'ready must be boolean' };
      }
      return { ok: true, msg: { type: 'set_ready', ready: parsed.ready } };
    }
    case 'start_race':
      return { ok: true, msg: { type: 'start_race' } };
    case 'set_world': {
      const worldId = validateWorldId(parsed.worldId);
      if (!worldId) return { ok: false, error: 'Invalid world' };
      return { ok: true, msg: { type: 'set_world', worldId } };
    }
    case 'rematch':
      return { ok: true, msg: { type: 'rematch' } };
    case 'leave_room':
      return { ok: true, msg: { type: 'leave_room' } };
    case 'input': {
      const input = validateInput(parsed.input);
      if (!input) return { ok: false, error: 'Invalid input payload' };
      return { ok: true, msg: { type: 'input', input } };
    }
    case 'ping': {
      if (typeof parsed.t !== 'number' || !Number.isFinite(parsed.t)) {
        return { ok: false, error: 'Invalid ping timestamp' };
      }
      return { ok: true, msg: { type: 'ping', t: parsed.t } };
    }
    default:
      return { ok: false, error: 'Unhandled message type' };
  }
}
