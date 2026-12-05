import { describe, expect, it } from 'vitest';
import type { FreeTextQuestion, MultipleChoiceQuestion } from '@xmas-quiz/shared';
import {
  correctAnswerText,
  editDistance,
  isAnswerCorrect,
  matchesFreeText,
  normaliseFreeText,
} from '../../src/domain/answerMatching.ts';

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

const mcQuestion: MultipleChoiceQuestion = {
  kind: 'multipleChoice',
  prompt: 'Which reindeer has a red nose?',
  choices: ['Dasher', 'Rudolph', 'Blitzen'],
  correctIndex: 1,
  timeLimitSeconds: 20,
};

const ftQuestion: FreeTextQuestion = {
  kind: 'freeText',
  prompt: 'Who wrote A Christmas Carol?',
  acceptedAnswers: ['Charles Dickens', 'Dickens'],
  timeLimitSeconds: 20,
};

describe('isAnswerCorrect', () => {
  it('marks multiple choice by index', () => {
    expect(isAnswerCorrect(mcQuestion, { kind: 'choice', choiceIndex: 1 })).toBe(true);
    expect(isAnswerCorrect(mcQuestion, { kind: 'choice', choiceIndex: 0 })).toBe(false);
  });

  it('marks free text with fuzzy matching', () => {
    expect(isAnswerCorrect(ftQuestion, { kind: 'text', text: 'dickins' })).toBe(true);
    expect(isAnswerCorrect(ftQuestion, { kind: 'text', text: 'Shakespeare' })).toBe(false);
  });

  it('treats a payload of the wrong kind as incorrect', () => {
    expect(isAnswerCorrect(mcQuestion, { kind: 'text', text: 'Rudolph' })).toBe(false);
    expect(isAnswerCorrect(ftQuestion, { kind: 'choice', choiceIndex: 0 })).toBe(false);
  });
});

describe('correctAnswerText', () => {
  it('shows the correct choice or the first accepted answer', () => {
    expect(correctAnswerText(mcQuestion)).toBe('Rudolph');
    expect(correctAnswerText(ftQuestion)).toBe('Charles Dickens');
  });

  // Questions are re-read from DynamoDB, so corrupt data must not crash a live game.
  it('returns an empty string rather than throwing for corrupt questions', () => {
    expect(correctAnswerText({ ...mcQuestion, correctIndex: 7 })).toBe('');
    expect(correctAnswerText({ ...ftQuestion, acceptedAnswers: [] })).toBe('');
  });
});
