import type { ErrorCode } from '@xmas-quiz/shared';

/**
 * Player-facing wording for every error code. `Record<ErrorCode, string>` means adding a new
 * code to the protocol is a compile error here until it has a message.
 */
export const errorMessages: Record<ErrorCode, string> = {
  BAD_MESSAGE: 'That message was not understood.',
  NOT_ALLOWED: 'Only the host can do that.',
  ILLEGAL_TRANSITION: "That can't be done right now.",
  NOT_ACCEPTING_ANSWERS: "Answers aren't open for this question.",
  WRONG_QUESTION: 'That answer was for a different question.',
  TOO_LATE: "Time's up — that answer arrived too late.",
  ALREADY_ANSWERED: "You've already answered this one.",
  INVALID_ANSWER: "That answer doesn't fit this question.",
  CONFLICT: 'The game moved on — refreshing.',
  GAME_NOT_FOUND: 'This game has ended or does not exist.',
  INTERNAL: 'Something went wrong. Please try again.',
};
