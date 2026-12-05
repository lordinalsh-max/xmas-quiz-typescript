import { describe, expect, it } from 'vitest';
import type { AnswerPayload, FreeTextQuestion, MultipleChoiceQuestion } from '@xmas-quiz/shared';
import {
  scoreQuestion,
  validateSubmission,
  type SubmissionInput,
} from '../../src/domain/answers.ts';
import type { GameState } from '../../src/domain/gameState.ts';
import { ANSWER_GRACE_MS } from '../../src/domain/timing.ts';

const mc: MultipleChoiceQuestion = {
  kind: 'multipleChoice',
  prompt: 'Which reindeer has a red nose?',
  choices: ['Dasher', 'Rudolph', 'Blitzen'],
  correctIndex: 1,
  timeLimitSeconds: 20,
};

const ft: FreeTextQuestion = {
  kind: 'freeText',
  prompt: 'Who wrote A Christmas Carol?',
  acceptedAnswers: ['Charles Dickens'],
  timeLimitSeconds: 20,
};

const openedAt = 100_000;
const deadline = openedAt + 20_000;
const open: GameState = { phase: 'QUESTION_OPEN', questionIndex: 4, openedAt, deadline };
const choice = (choiceIndex: number): AnswerPayload => ({ kind: 'choice', choiceIndex });
const text = (value: string): AnswerPayload => ({ kind: 'text', text: value });

describe('validateSubmission', () => {
  // Annotated with the input type so overrides may use any GameState / Question, not just
  // the narrowed types of `open` and `mc`.
  const base: SubmissionInput = {
    state: open,
    question: mc,
    questionIndex: 4,
    answer: choice(1),
    receivedAt: openedAt + 3_000,
  };

  it('accepts a well-formed, on-time answer to the open question', () => {
    expect(validateSubmission(base)).toEqual({
      ok: true,
      value: { questionIndex: 4, answer: choice(1), receivedAt: openedAt + 3_000 },
    });
  });

  it('accepts an answer inside the grace period', () => {
    expect(validateSubmission({ ...base, receivedAt: deadline + ANSWER_GRACE_MS }).ok).toBe(true);
  });

  it.each<[string, Partial<SubmissionInput>, string]>([
    ['question closed', { state: { ...open, phase: 'QUESTION_CLOSED' } }, 'NOT_ACCEPTING_ANSWERS'],
    ['lobby', { state: { phase: 'LOBBY' } }, 'NOT_ACCEPTING_ANSWERS'],
    [
      'answer revealed',
      { state: { phase: 'ANSWER_REVEALED', questionIndex: 4, openedAt } },
      'NOT_ACCEPTING_ANSWERS',
    ],
    ['stale question index', { questionIndex: 3 }, 'WRONG_QUESTION'],
    ['after grace period', { receivedAt: deadline + ANSWER_GRACE_MS + 1 }, 'TOO_LATE'],
    ['choice out of range', { answer: choice(3) }, 'INVALID_ANSWER'],
    ['text for a multiple-choice question', { answer: text('Rudolph') }, 'INVALID_ANSWER'],
    ['choice for a free-text question', { question: ft, answer: choice(0) }, 'INVALID_ANSWER'],
    ['blank text', { question: ft, answer: text('   ') }, 'INVALID_ANSWER'],
  ])('rejects: %s', (_label, overrides, expected) => {
    expect(validateSubmission({ ...base, ...overrides })).toEqual({ ok: false, error: expected });
  });

  it('checks phase before index before time before shape (most useful error first)', () => {
    const everythingWrong = {
      state: { phase: 'LOBBY' } as const,
      question: mc,
      questionIndex: 99,
      answer: choice(99),
      receivedAt: Number.MAX_SAFE_INTEGER,
    };
    expect(validateSubmission(everythingWrong)).toEqual({
      ok: false,
      error: 'NOT_ACCEPTING_ANSWERS',
    });
  });
});

describe('scoreQuestion', () => {
  it('marks and scores each answer using server receive times', () => {
    const results = scoreQuestion(mc, openedAt, [
      { playerId: 'fast', answer: choice(1), receivedAt: openedAt },
      { playerId: 'half', answer: choice(1), receivedAt: openedAt + 10_000 },
      { playerId: 'wrong', answer: choice(0), receivedAt: openedAt + 1_000 },
      { playerId: 'grace', answer: choice(1), receivedAt: deadline + 1_000 },
    ]);
    expect(results).toEqual([
      { playerId: 'fast', correct: true, points: 1500 },
      { playerId: 'half', correct: true, points: 1250 },
      { playerId: 'wrong', correct: false, points: 0 },
      { playerId: 'grace', correct: true, points: 1000 },
    ]);
  });

  it('scores free text with fuzzy matching', () => {
    const [result] = scoreQuestion(ft, openedAt, [
      { playerId: 'p', answer: text('charles dikens'), receivedAt: openedAt + 20_000 },
    ]);
    expect(result).toEqual({ playerId: 'p', correct: true, points: 1000 });
  });

  it('returns nothing when nobody answered', () => {
    expect(scoreQuestion(mc, openedAt, [])).toEqual([]);
  });
});
