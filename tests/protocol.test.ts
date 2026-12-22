import { describe, expect, it } from 'vitest';
import {
  MAX_DISPLAY_NAME_LENGTH,
  MAX_WS_PAYLOAD_BYTES,
  TRACK_HALF_WIDTH,
  TRACK_MAX_ALTITUDE,
  TRACK_MIN_ALTITUDE,
} from '../src/shared/constants.js';
import {
  clampKinematicBounds,
  parseClientMessage,
  sanitizeDisplayName,
  validateRoomCode,
} from '../src/shared/protocol.js';

describe('WebSocket protocol validation & sanitization', () => {
  it('sanitizes XSS payloads, control characters, and enforces 16-char cap', () => {
    expect(sanitizeDisplayName('<script>alert(1)</script>')).not.toMatch(/[<>'"`]/);
    expect(sanitizeDisplayName('<img src=x onerror=alert(1)>')).not.toMatch(/[<>]/);
    expect(sanitizeDisplayName('   ')).toBe('Sky Pilot');
    expect(sanitizeDisplayName('<<<<>>>>')).toBe('Sky Pilot');
    expect(sanitizeDisplayName('SuperLongCapybaraPilotName9999')).toHaveLength(
      MAX_DISPLAY_NAME_LENGTH,
    );
    expect(sanitizeDisplayName('Capy\u0000\u0007Star!')).toBe('CapyStar!');
  });

  it('validates room codes strictly against the unambiguous 6-char alphabet', () => {
    expect(validateRoomCode('abc234')).toBe('ABC234');
    expect(validateRoomCode('  WXYZ79 ')).toBe('WXYZ79');
    expect(validateRoomCode('000000')).toBeNull(); // '0' disallowed
    expect(validateRoomCode('OOOOOO')).toBeNull(); // 'O' disallowed
    expect(validateRoomCode('111111')).toBeNull(); // '1' disallowed
    expect(validateRoomCode('IIIIII')).toBeNull(); // 'I' disallowed
    expect(validateRoomCode('SHORT')).toBeNull();
    expect(validateRoomCode('TOOLONG7')).toBeNull();
  });

  it('rejects malformed, oversized, unknown-type, and prototype-polluting payloads', () => {
    expect(parseClientMessage('{not json')).toMatchObject({ ok: false });
    expect(parseClientMessage('[]')).toMatchObject({ ok: false });
    expect(parseClientMessage('null')).toMatchObject({ ok: false });
    expect(parseClientMessage(JSON.stringify({ type: 'exec_shell' }))).toMatchObject({
      ok: false,
    });
    expect(
      parseClientMessage('{"type":"create_room","__proto__":{"admin":true}}'),
    ).toMatchObject({ ok: false });

    const oversized = JSON.stringify({
      type: 'create_room',
      name: 'A'.repeat(MAX_WS_PAYLOAD_BYTES + 128),
      pilot: 'capy',
    });
    expect(parseClientMessage(oversized)).toMatchObject({ ok: false, error: 'Payload too large' });
  });

  it('validates and clamps input numeric values and rejects non-finite numbers', () => {
    const valid = parseClientMessage(
      JSON.stringify({
        type: 'input',
        input: {
          seq: 12,
          steer: 99,
          pitch: -42,
          drift: true,
          fire: false,
          roll: true,
          useItem: false,
        },
      }),
    );
    expect(valid.ok).toBe(true);
    if (valid.ok && valid.msg.type === 'input') {
      expect(valid.msg.input.steer).toBe(1);
      expect(valid.msg.input.pitch).toBe(-1);
      expect(valid.msg.input.roll).toBe(true);
    }

    // Stringified non-finite / wrong type rejected
    expect(
      parseClientMessage(
        JSON.stringify({
          type: 'input',
          input: { seq: 1, steer: 'NaN', pitch: 0 },
        }),
      ),
    ).toMatchObject({ ok: false });
  });

  it('clamps kinematic bounds safely inside finite track limits', () => {
    const clamped = clampKinematicBounds(
      {
        s: Number.POSITIVE_INFINITY,
        lateral: 9999,
        altitude: -50,
        headingOffset: 25,
        speed: 9999,
      },
      1800,
    );
    expect(clamped.s).toBe(0);
    expect(clamped.lateral).toBe(TRACK_HALF_WIDTH);
    expect(clamped.altitude).toBe(TRACK_MIN_ALTITUDE);
    expect(clamped.headingOffset).toBe(Math.PI);
    expect(clamped.speed).toBe(160);

    const clampedHighAlt = clampKinematicBounds({ altitude: 500 }, 1800);
    expect(clampedHighAlt.altitude).toBe(TRACK_MAX_ALTITUDE);
  });
});
