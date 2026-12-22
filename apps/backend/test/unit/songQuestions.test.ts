import { describe, expect, it } from 'vitest';
import type { AnswerPayload, SongQuestion } from '@xmas-quiz/shared';
import { correctAnswerText, isAnswerCorrect, markAnswer } from '../../src/domain/answerMatching.ts';
import { scoreQuestion, validateSubmission, yourResult } from '../../src/domain/answers.ts';
import type { GameState } from '../../src/domain/gameState.ts';
import { toHostQuestion } from '../../src/domain/quizNavigation.ts';
import { pointsFor } from '../../src/domain/scoring.ts';

const song: SongQuestion = {
  kind: 'song',
  prompt: 'Name that tune!',
  audio: { key: 'media/clip.mp3' },
  acceptedTitles: ['Fairytale of New York'],
  acceptedArtists: ['The Pogues', 'Pogues and Kirsty MacColl'],
  timeLimitSeconds: 20,
};
const sung = (title: string, artist: string): AnswerPayload => ({ kind: 'song', title, artist });

describe('markAnswer for songs', () => {
  it.each([
    ['both right', sung('Fairytale of New York', 'Pogues'), 1, { title: true, artist: true }],
    ['title only', sung('fairytale of new york', ''), 0.5, { title: true, artist: false }],
    ['artist only', sung('', 'the pogues'), 0.5, { title: false, artist: true }],
    ['neither', sung('Jingle Bells', 'Wham!'), 0, { title: false, artist: false }],
    ['a typo in each', sung('Fairytale of New Yrok', 'The Pouges'), 0, undefined],
    ['one typo in the title', sung('Fairytale of New Yrk', 'Pogues'), 1, undefined],
  ])('%s', (_label, answer, fraction, parts) => {
    const marking = markAnswer(song, answer);
    expect(marking.fraction).toBe(fraction);
    if (parts) expect(marking.parts).toEqual(parts);
  });

  it('gives nothing for an answer of the wrong kind', () => {
    expect(markAnswer(song, { kind: 'text', text: 'Fairytale of New York' })).toEqual({
      fraction: 0,
      parts: { title: false, artist: false },
    });
  });

  it('counts only a fully right answer as correct', () => {
    expect(isAnswerCorrect(song, sung('Fairytale of New York', 'The Pogues'))).toBe(true);
    expect(isAnswerCorrect(song, sung('Fairytale of New York', ''))).toBe(false);
  });

  it('reveals the first accepted title and artist', () => {
    expect(correctAnswerText(song)).toBe('Fairytale of New York by The Pogues');
  });
});

describe('pointsFor with a fraction', () => {
  it('halves the full score, rounding to whole points', () => {
    // (1 + 99 × 15/20) / 2 = 37.6 → 38
    expect(pointsFor({ fraction: 0.5, elapsedMs: 5_000, timeLimitMs: 20_000 })).toBe(38);
  });

  it('still scores a half-right answer at the very end', () => {
    expect(pointsFor({ fraction: 0.5, elapsedMs: 20_000, timeLimitMs: 20_000 })).toBe(1);
  });

  it('clamps fractions outside 0..1', () => {
    expect(pointsFor({ fraction: 2, elapsedMs: 20_000, timeLimitMs: 20_000 })).toBe(1);
    expect(pointsFor({ fraction: -1, elapsedMs: 0, timeLimitMs: 20_000 })).toBe(0);
  });
});

describe('song submissions and scoring', () => {
  const state: GameState = {
    phase: 'QUESTION_OPEN',
    questionIndex: 0,
    openedAt: 0,
    deadline: 20_000,
  };
  const submit = (answer: AnswerPayload) =>
    validateSubmission({ state, question: song, questionIndex: 0, answer, receivedAt: 1_000 });

  it('accepts half an answer but not an empty one', () => {
    expect(submit(sung('', 'Pogues')).ok).toBe(true);
    expect(submit(sung('Fairytale', '')).ok).toBe(true);
    expect(submit(sung('  ', ''))).toEqual({ ok: false, error: 'INVALID_ANSWER' });
  });

  it('rejects a song answer to another kind of question and vice versa', () => {
    expect(submit({ kind: 'text', text: 'Pogues' })).toEqual({
      ok: false,
      error: 'INVALID_ANSWER',
    });
  });

  it('scores each player with their halves', () => {
    const results = scoreQuestion(song, 0, [
      { playerId: 'nan', answer: sung('Fairytale of New York', ''), receivedAt: 0 },
      { playerId: 'dad', answer: sung('Fairytale of New York', 'Pogues'), receivedAt: 0 },
    ]);
    expect(results).toEqual([
      { playerId: 'nan', correct: false, points: 50, parts: { title: true, artist: false } },
      { playerId: 'dad', correct: true, points: 100, parts: { title: true, artist: true } },
    ]);
  });
});

describe('yourResult (what a reconnecting player is told)', () => {
  it('re-derives song halves from the stored answer', () => {
    expect(
      yourResult(song, { answer: sung('', 'The Pogues'), correct: false, points: 600 }),
    ).toEqual({ correct: false, points: 600, parts: { title: false, artist: true } });
  });

  it('reports no answer as wrong with no points', () => {
    expect(yourResult(song, null)).toEqual({ correct: false, points: 0 });
  });

  it('treats an answer stored before marking as unscored', () => {
    expect(yourResult(song, { answer: sung('x', 'y') })).toMatchObject({
      correct: false,
      points: 0,
    });
  });

  it('has no parts for other question kinds', () => {
    const mc = {
      kind: 'multipleChoice' as const,
      prompt: 'Q',
      choices: ['a', 'b'],
      correctIndex: 0,
      timeLimitSeconds: 20,
    };
    expect(
      yourResult(mc, { answer: { kind: 'choice', choiceIndex: 0 }, correct: true, points: 9 }),
    ).toEqual({ correct: true, points: 9 });
  });
});

describe('toHostQuestion for songs', () => {
  it('sends the host the clip URL but no accepted answers', () => {
    const pub = toHostQuestion({ index: 3, roundIndex: 1, roundTitle: 'Music', question: song });
    expect(pub).toEqual({
      kind: 'song',
      index: 3,
      roundIndex: 1,
      roundTitle: 'Music',
      prompt: 'Name that tune!',
      timeLimitSeconds: 20,
      audio: { url: '/media/clip.mp3' },
    });
    expect(JSON.stringify(pub)).not.toContain('Pogues');
  });
});
