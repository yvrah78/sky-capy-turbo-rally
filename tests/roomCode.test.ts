import { describe, expect, it } from 'vitest';
import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from '../src/shared/constants.js';
import { generatePlayerId, generateRoomCode } from '../src/server/roomCode.js';

describe('CSPRNG room code & player ID generation', () => {
  it('generates 6-char codes strictly from the unambiguous alphabet', () => {
    const allowed = new Set(ROOM_CODE_ALPHABET.split(''));
    const ambiguous = ['0', 'O', '1', 'I'];
    const seen = new Set<string>();

    for (let i = 0; i < 1500; i++) {
      const code = generateRoomCode(seen);
      expect(code).toHaveLength(ROOM_CODE_LENGTH);
      for (const ch of code) {
        expect(allowed.has(ch)).toBe(true);
        expect(ambiguous).not.toContain(ch);
      }
      seen.add(code);
    }

    expect(seen.size).toBe(1500);
  });

  it('exhibits reasonable character distribution across the 32-char alphabet', () => {
    const counts = new Map<string, number>();
    for (let i = 0; i < 1000; i++) {
      const code = generateRoomCode();
      for (const ch of code) {
        counts.set(ch, (counts.get(ch) ?? 0) + 1);
      }
    }
    // Every character in the 32-char alphabet should appear multiple times in 6000 draws (expected ~187)
    expect(counts.size).toBe(ROOM_CODE_ALPHABET.length);
    for (const c of counts.values()) {
      expect(c).toBeGreaterThan(80);
    }
  });

  it('generates RFC 4122 v4 UUIDs for player IDs', () => {
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    const ids = new Set<string>();
    for (let i = 0; i < 100; i++) {
      const id = generatePlayerId();
      expect(id).toMatch(uuidRegex);
      ids.add(id);
    }
    expect(ids.size).toBe(100);
  });
});
