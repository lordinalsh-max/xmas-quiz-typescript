import { describe, expect, it } from 'vitest';
import { PlayerNameSchema, playerNameKey } from '../src/player.ts';

describe('PlayerNameSchema', () => {
  it('trims and collapses whitespace', () => {
    expect(PlayerNameSchema.parse('  Auntie   Jo  ')).toBe('Auntie Jo');
  });

  it('allows emoji and counts each as one character', () => {
    const name = 'Grandad 🎅🎅🎅🎅🎅🎅🎅🎅🎅🎅🎅🎅'; // 8 + 12 = 20 code points
    expect(PlayerNameSchema.parse(name)).toBe(name);
  });

  it('counts a multi-code-point emoji as one character', () => {
    const name = `${'x'.repeat(19)}👨‍👩‍👧`; // 19 + 1 grapheme
    expect(PlayerNameSchema.parse(name)).toBe(name);
  });

  it.each([
    ['stacked combining marks', `Z${'́'.repeat(100)}`],
    ['empty', ''],
    ['only spaces', '    '],
    ['too long', 'x'.repeat(21)],
    ['control character', 'Bob\u0007'],
  ])('rejects %s', (_label, input) => {
    expect(PlayerNameSchema.safeParse(input).success).toBe(false);
  });
});

describe('playerNameKey', () => {
  it('makes case variants collide', () => {
    expect(playerNameKey('Nan')).toBe(playerNameKey('NAN'));
  });

  it('makes compatibility variants collide', () => {
    // Full-width "Ｎａｎ" normalises to "Nan" under NFKC.
    expect(playerNameKey('Ｎａｎ')).toBe(playerNameKey('nan'));
  });
});
