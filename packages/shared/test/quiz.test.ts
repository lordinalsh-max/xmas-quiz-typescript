import { describe, expect, it } from 'vitest';
import { LIMITS, QuestionSchema, QuizInputSchema } from '../src/quiz.ts';

const mc = (overrides: Record<string, unknown> = {}) => ({
  kind: 'multipleChoice',
  prompt: 'Which reindeer has a red nose?',
  choices: ['Dasher', 'Rudolph', 'Blitzen'],
  correctIndex: 1,
  ...overrides,
});

const ft = (overrides: Record<string, unknown> = {}) => ({
  kind: 'freeText',
  prompt: 'Who wrote A Christmas Carol?',
  acceptedAnswers: ['Charles Dickens', 'Dickens'],
  ...overrides,
});

const quiz = (questionsPerRound: number, rounds = 1) => ({
  title: 'Family Quiz',
  rounds: Array.from({ length: rounds }, (_, r) => ({
    title: `Round ${r + 1}`,
    questions: Array.from({ length: questionsPerRound }, () => mc()),
  })),
});

describe('QuestionSchema', () => {
  it('accepts a multiple-choice question and applies the default time limit', () => {
    const parsed = QuestionSchema.parse(mc());
    expect(parsed.timeLimitSeconds).toBe(LIMITS.defaultTimeLimitSeconds);
  });

  it('accepts a free-text question', () => {
    expect(QuestionSchema.parse(ft({ timeLimitSeconds: 30 }))).toMatchObject({
      kind: 'freeText',
      timeLimitSeconds: 30,
    });
  });

  it('trims text fields', () => {
    expect(QuestionSchema.parse(mc({ prompt: '  Hi?  ' })).prompt).toBe('Hi?');
  });

  it.each([
    ['correctIndex out of range', mc({ correctIndex: 3 })],
    ['negative correctIndex', mc({ correctIndex: -1 })],
    ['one choice', mc({ choices: ['Only'], correctIndex: 0 })],
    ['too many choices', mc({ choices: ['a', 'b', 'c', 'd', 'e', 'f', 'g'] })],
    ['blank choice', mc({ choices: ['a', '   '] })],
    ['blank prompt', mc({ prompt: '   ' })],
    ['time limit too short', mc({ timeLimitSeconds: 2 })],
    ['time limit too long', mc({ timeLimitSeconds: 600 })],
    ['fractional time limit', mc({ timeLimitSeconds: 10.5 })],
    ['no accepted answers', ft({ acceptedAnswers: [] })],
    ['unknown kind', { ...mc(), kind: 'trueFalse' }],
  ])('rejects %s', (_label, input) => {
    expect(QuestionSchema.safeParse(input).success).toBe(false);
  });

  it('reports the cross-field error on correctIndex', () => {
    const result = QuestionSchema.safeParse(mc({ correctIndex: 9 }));
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(['correctIndex']);
  });
});

describe('QuizInputSchema', () => {
  it('accepts a quiz at the total question limit', () => {
    expect(QuizInputSchema.safeParse(quiz(50, 2)).success).toBe(true);
  });

  it('rejects a quiz over the total question limit', () => {
    expect(QuizInputSchema.safeParse(quiz(34, 3)).success).toBe(false);
  });

  it('rejects a quiz with no rounds or an empty round', () => {
    expect(QuizInputSchema.safeParse({ title: 'x', rounds: [] }).success).toBe(false);
    expect(QuizInputSchema.safeParse(quiz(0)).success).toBe(false);
  });
});
