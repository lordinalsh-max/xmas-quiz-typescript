import { describe, expect, it } from 'vitest';
import { hashToken, tokenMatchesHash } from '../../src/security.ts';

describe('token hashing', () => {
  const hash = hashToken('s3cret-token');

  it('produces a 64-character hex SHA-256 digest', () => {
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hashToken('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });

  it('matches only the original token', () => {
    expect(tokenMatchesHash('s3cret-token', hash)).toBe(true);
    expect(tokenMatchesHash('s3cret-tokeN', hash)).toBe(false);
  });

  it('rejects missing or empty tokens and malformed hashes', () => {
    expect(tokenMatchesHash(undefined, hash)).toBe(false);
    expect(tokenMatchesHash('', hashToken(''))).toBe(false);
    expect(tokenMatchesHash('s3cret-token', 'not-hex')).toBe(false);
  });
});
