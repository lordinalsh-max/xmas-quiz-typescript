import { describe, expect, it } from 'vitest';
import type { FreeTextQuestion, MultipleChoiceQuestion } from '@xmas-quiz/shared';
import { correctAnswerText, isAnswerCorrect } from '../../src/domain/answerMatching.ts';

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
