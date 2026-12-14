import { describe, expect, it } from 'vitest';
import { editDistance, graphemes, matchesFreeText, normaliseFreeText } from '../src/text.ts';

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

describe('normaliseFreeText', () => {
  it.each([
    ['  The Muppet’s Christmas Carol! ', 'muppets christmas carol'],
    ['Noël', 'noel'],
    ['Tom & Jerry', 'tom and jerry'],
    ['A Partridge in a Pear Tree', 'partridge in a pear tree'],
    ['an Elf', 'elf'],
    ['ELF', 'elf'],
    ['Home   Alone 2', 'home alone 2'],
    ['Anne', 'anne'], // "an" only stripped as a whole word
    ['?!', ''],
  ])('%j → %j', (input, expected) => {
    expect(normaliseFreeText(input)).toBe(expected);
  });
});

describe('editDistance', () => {
  it.each([
    ['', '', 0],
    ['abc', '', 3],
    ['', 'abc', 3],
    ['rudolph', 'rudolph', 0],
    ['rudolf', 'rudolph', 2],
    ['rudolp', 'rudolph', 1],
    ['kitten', 'sitting', 3],
    ['🎅x', '🎅y', 1],
  ])('%j vs %j = %i', (a, b, expected) => {
    expect(editDistance(a, b)).toBe(expected);
    expect(editDistance(b, a)).toBe(expected); // symmetric
  });
});

describe('matchesFreeText', () => {
  const dickens = ['Charles Dickens', 'Dickens'];

  it('matches any accepted answer after normalisation', () => {
    expect(matchesFreeText('dickens', dickens)).toBe(true);
    expect(matchesFreeText('CHARLES DICKENS.', dickens)).toBe(true);
  });

  it('forgives one typo on longer answers', () => {
    expect(matchesFreeText('Dikens', dickens)).toBe(true);
    expect(matchesFreeText('Rudolp', ['Rudolph'])).toBe(true);
  });

  it('does not forgive two typos', () => {
    expect(matchesFreeText('Dkns', dickens)).toBe(false);
  });

  // Deliberate trade-off (see docs/plan.md, Scoring): one edit is the most we can allow
  // without confusing genuinely different answers that are close in spelling.
  it('keeps similar reindeer apart', () => {
    expect(matchesFreeText('Dancer', ['Prancer'])).toBe(false);
    expect(matchesFreeText('Dasher', ['Dancer'])).toBe(false);
  });

  it('needs an explicit alias for spelling variants two edits apart', () => {
    expect(matchesFreeText('Rudolf', ['Rudolph'])).toBe(false);
    expect(matchesFreeText('Rudolf', ['Rudolph', 'Rudolf'])).toBe(true);
  });

  it('requires short answers to match exactly', () => {
    expect(matchesFreeText('Elf', ['Elf'])).toBe(true);
    expect(matchesFreeText('Elk', ['Elf'])).toBe(false);
  });

  it('requires numbers to match exactly, however long', () => {
    expect(matchesFreeText('1843', ['1843'])).toBe(true);
    expect(matchesFreeText('1844', ['1843'])).toBe(false);
    expect(matchesFreeText('12346', ['12345'])).toBe(false);
  });

  it('never accepts a blank answer', () => {
    expect(matchesFreeText('   ', ['x'])).toBe(false);
    expect(matchesFreeText('!!!', ['?'])).toBe(false);
  });
});
