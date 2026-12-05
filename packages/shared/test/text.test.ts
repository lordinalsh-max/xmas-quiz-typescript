import { describe, expect, it } from 'vitest';
import { graphemes } from '../src/text.ts';

describe('graphemes', () => {
  it.each([
    ['', 0],
    ['abc', 3],
    ['🎅', 1],
    ['👨‍👩‍👧', 1], // family emoji: 5 code points joined by zero-width joiners
    ['🇬🇧', 1], // flag: 2 regional-indicator code points
    ['é', 1], // "e" + combining acute accent
  ])('%j has %i graphemes', (text, expected) => {
    expect(graphemes(text)).toHaveLength(expected);
  });
});
