import { randomBytes, randomUUID } from 'node:crypto';
import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from '../shared/constants.js';

/**
 * Generates an unambiguous 6-character room code using CSPRNG.
 * ROOM_CODE_ALPHABET has length 32 (power of 2), so (byte & 31) has zero modulo bias.
 */
export function generateRoomCode(existingCodes?: ReadonlySet<string>): string {
  for (let attempt = 0; attempt < 32; attempt++) {
    const bytes = randomBytes(ROOM_CODE_LENGTH);
    let code = '';
    for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
      code += ROOM_CODE_ALPHABET[bytes[i]! & 31]!;
    }
    if (!existingCodes || !existingCodes.has(code)) {
      return code;
    }
  }
  throw new Error('Unable to allocate unique room code');
}

export function generatePlayerId(): string {
  return randomUUID();
}
