import type { AnswerPayload, ErrorCode, Question } from '@xmas-quiz/shared';
import { isAnswerCorrect } from './answerMatching.ts';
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
  }
}

export interface RecordedAnswer {
  readonly playerId: string;
  readonly answer: AnswerPayload;
  readonly receivedAt: number;
}

export interface AnswerResult {
  readonly playerId: string;
  readonly correct: boolean;
  readonly points: number;
}

/** Marks and scores every answer to one question. Players who didn't answer aren't listed. */
export function scoreQuestion(
  question: Question,
  openedAt: number,
  answers: readonly RecordedAnswer[],
): AnswerResult[] {
  const timeLimitMs = question.timeLimitSeconds * 1_000;
  return answers.map(({ playerId, answer, receivedAt }) => {
    const correct = isAnswerCorrect(question, answer);
    return {
      playerId,
      correct,
      points: pointsFor({ correct, elapsedMs: receivedAt - openedAt, timeLimitMs }),
    };
  });
}
