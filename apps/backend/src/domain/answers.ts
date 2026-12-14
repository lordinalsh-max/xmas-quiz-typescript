import type { AnswerPayload, ErrorCode, Question, SongParts, YourResult } from '@xmas-quiz/shared';
import { markAnswer } from './answerMatching.ts';
import type { GameState } from './gameState.ts';
import { err, ok, type Result } from './result.ts';
import { pointsFor } from './scoring.ts';
import { isWithinDeadline } from './timing.ts';

/**
 * `Extract<Union, Member>` keeps only the union members assignable to `Member` — here, the
 * subset of wire error codes that answer submission can produce.
 */
export type SubmissionError = Extract<
  ErrorCode,
  'NOT_ACCEPTING_ANSWERS' | 'WRONG_QUESTION' | 'TOO_LATE' | 'INVALID_ANSWER'
>;

export interface SubmissionInput {
  readonly state: GameState;
  readonly question: Question;
  readonly questionIndex: number;
  readonly answer: AnswerPayload;
  /** Server time the WebSocket frame arrived (API Gateway's requestTimeEpoch). */
  readonly receivedAt: number;
}

export interface AcceptedAnswer {
  readonly questionIndex: number;
  readonly answer: AnswerPayload;
  readonly receivedAt: number;
}

/**
 * Decides whether an answer may be recorded. "At most one answer per player per question" is
 * NOT checked here: that needs shared state, so it is enforced atomically by a DynamoDB
 * conditional write (Phase 3). Pure logic decides what it can; the database guards the rest.
 */
export function validateSubmission(
  input: SubmissionInput,
): Result<AcceptedAnswer, SubmissionError> {
  const { state, question, questionIndex, answer, receivedAt } = input;

  if (state.phase !== 'QUESTION_OPEN') return err('NOT_ACCEPTING_ANSWERS');
  if (questionIndex !== state.questionIndex) return err('WRONG_QUESTION');
  if (!isWithinDeadline(receivedAt, state.deadline)) return err('TOO_LATE');
  if (!isWellFormedFor(question, answer)) return err('INVALID_ANSWER');

  return ok({ questionIndex, answer, receivedAt });
}

function isWellFormedFor(question: Question, answer: AnswerPayload): boolean {
  switch (answer.kind) {
    case 'choice':
      return question.kind === 'multipleChoice' && answer.choiceIndex < question.choices.length;
    case 'text':
      return question.kind === 'freeText' && answer.text.trim() !== '';
    case 'song':
      // Half an answer is allowed: someone may know the artist but not the title.
      return (
        question.kind === 'song' && (answer.title.trim() !== '' || answer.artist.trim() !== '')
      );
  }
}

export interface RecordedAnswer {
  readonly playerId: string;
  readonly answer: AnswerPayload;
  readonly receivedAt: number;
}

export interface AnswerResult {
  readonly playerId: string;
  /** Fully right. A half-right song answer is not `correct` but still scores points. */
  readonly correct: boolean;
  readonly points: number;
  readonly parts?: SongParts;
}

/** Marks and scores every answer to one question. Players who didn't answer aren't listed. */
export function scoreQuestion(
  question: Question,
  openedAt: number,
  answers: readonly RecordedAnswer[],
): AnswerResult[] {
  const timeLimitMs = question.timeLimitSeconds * 1_000;
  return answers.map(({ playerId, answer, receivedAt }) => {
    const { fraction, parts } = markAnswer(question, answer);
    return {
      playerId,
      correct: fraction === 1,
      points: pointsFor({ fraction, elapsedMs: receivedAt - openedAt, timeLimitMs }),
      ...(parts ? { parts } : {}),
    };
  });
}

/**
 * What one player is told at the reveal. `marked` is their stored, already-scored answer (or
 * null if they didn't answer). Song halves are re-derived from the stored answer rather than
 * stored separately: marking is pure, so the result is the same as at the reveal.
 */
export function yourResult(
  question: Question,
  marked: {
    readonly answer: AnswerPayload;
    readonly correct?: boolean | undefined;
    readonly points?: number | undefined;
  } | null,
): YourResult {
  if (!marked) return { correct: false, points: 0 };
  const { parts } = markAnswer(question, marked.answer);
  return {
    correct: marked.correct ?? false,
    points: marked.points ?? 0,
    ...(parts ? { parts } : {}),
  };
}
