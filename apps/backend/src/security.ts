import { createHash, timingSafeEqual } from 'node:crypto';

/**
 * Bearer tokens are stored only as SHA-256 hashes, so a leaked table export can't be used to
 * impersonate a host or player. (Tokens are 256-bit random values, so a fast hash is fine —
 * slow password hashing like bcrypt is for low-entropy human passwords.)
 */
export function hashToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

/**
 * Constant-time comparison: a normal `===` returns early on the first different character,
 * which in principle leaks how much of a guess was right through response timing.
 */
export function tokenMatchesHash(token: string | undefined, expectedHash: string): boolean {
  if (token === undefined || token === '') return false;
  const actual = Buffer.from(hashToken(token), 'hex');
  const expected = Buffer.from(expectedHash, 'hex');
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
