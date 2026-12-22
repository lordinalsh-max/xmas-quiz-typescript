import { z } from 'zod';
import { LIMITS, type PublicQuestion } from './quiz.ts';

/**
 * WebSocket protocol. Every message is a JSON object with a literal `type` field — a
 * discriminated union. Client→server messages are untrusted, so they have zod schemas and are
 * parsed at the boundary. Server→client messages are produced by our own code, so a plain
 * TypeScript union is enough for the compiler to check every send.
 */

// ---------- Answers ----------

export const AnswerPayloadSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('choice'), choiceIndex: z.number().int().nonnegative() }),
  z.object({ kind: z.literal('text'), text: z.string().max(LIMITS.answerMax) }),
  z.object({
    kind: z.literal('song'),
    title: z.string().max(LIMITS.answerMax),
    artist: z.string().max(LIMITS.answerMax),
  }),
]);
export type AnswerPayload = z.infer<typeof AnswerPayloadSchema>;

/** Which halves of a song answer were right. */
export interface SongParts {
  readonly title: boolean;
  readonly artist: boolean;
}

/** A player's own result for one question, sent only to that player. */
export interface YourResult {
  /** True only when fully right (for a song: title AND artist). */
  readonly correct: boolean;
  readonly points: number;
  /** Song questions only. */
  readonly parts?: SongParts;
}

// ---------- Host commands ----------

export const HOST_COMMANDS = [
  'startGame',
  'showQuestion',
  'openQuestion',
  'closeQuestion',
  'revealAnswer',
  'showScoreboard',
  'next',
  'endGame',
] as const;
export const HostCommandSchema = z.enum(HOST_COMMANDS);
export type HostCommand = z.infer<typeof HostCommandSchema>;

// ---------- Client → server ----------

export const ClientMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('sync') }),
  z.object({ type: z.literal('ping') }),
  z.object({
    type: z.literal('player.submitAnswer'),
    questionIndex: z.number().int().nonnegative(),
    answer: AnswerPayloadSchema,
  }),
  z.object({ type: z.literal('host.command'), command: HostCommandSchema }),
]);
export type ClientMessage = z.infer<typeof ClientMessageSchema>;

/** Parses a raw WebSocket frame body. Never throws: bad JSON and bad shapes both return null. */
export function parseClientMessage(raw: string | undefined): ClientMessage | null {
  if (raw === undefined) return null;
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return null;
  }
  const parsed = ClientMessageSchema.safeParse(json);
  return parsed.success ? parsed.data : null;
}

// ---------- Server → client ----------

export type GamePhaseName =
  | 'LOBBY'
  | 'ROUND_INTRO'
  /** The quizmaster is reading the question aloud; answers aren't open yet (ADR 0016). */
  | 'QUESTION_READY'
  | 'QUESTION_OPEN'
  | 'QUESTION_CLOSED'
  | 'ANSWER_REVEALED'
  | 'SCOREBOARD'
  | 'FINISHED';

/**
 * Which host commands are legal in each phase. The backend's state machine is the authority;
 * this table lets the host screen show only the buttons that will work, and a backend test
 * (gameState.test.ts) fails if the two ever disagree.
 */
export const LEGAL_HOST_COMMANDS: Readonly<Record<GamePhaseName, readonly HostCommand[]>> = {
  LOBBY: ['startGame', 'endGame'],
  ROUND_INTRO: ['showQuestion', 'endGame'],
  QUESTION_READY: ['openQuestion', 'endGame'],
  QUESTION_OPEN: ['closeQuestion', 'revealAnswer', 'endGame'],
  QUESTION_CLOSED: ['revealAnswer', 'endGame'],
  ANSWER_REVEALED: ['showScoreboard', 'next', 'endGame'],
  SCOREBOARD: ['next', 'endGame'],
  FINISHED: [],
};

export interface PublicPlayer {
  readonly playerId: string;
  readonly name: string;
  readonly score: number;
  readonly connected: boolean;
}

export interface Standing {
  readonly playerId: string;
  readonly name: string;
  readonly score: number;
  /** Competition ranking: equal scores share a rank, the next rank is skipped (1, 1, 3). */
  readonly rank: number;
}

export interface PublicGameState {
  readonly gameId: string;
  readonly joinCode: string;
  readonly quizTitle: string;
  readonly phase: GamePhaseName;
  readonly roundIndex: number | null;
  readonly roundTitle: string | null;
  readonly totalQuestions: number;
  /** Which question the game is on. Set even while `question` is withheld from players. */
  readonly questionIndex: number | null;
  /** For players this is null until answers open, and never includes the prompt. */
  readonly question: PublicQuestion | null;
  readonly deadline: number | null;
  readonly players: readonly PublicPlayer[];
}

export type ErrorCode =
  | 'BAD_MESSAGE'
  | 'NOT_ALLOWED'
  | 'ILLEGAL_TRANSITION'
  | 'NOT_ACCEPTING_ANSWERS'
  | 'WRONG_QUESTION'
  | 'TOO_LATE'
  | 'ALREADY_ANSWERED'
  | 'INVALID_ANSWER'
  | 'CONFLICT'
  | 'GAME_NOT_FOUND'
  | 'INTERNAL';

export type ServerMessage =
  | {
      readonly type: 'game.state';
      readonly state: PublicGameState;
      readonly serverNow: number;
      /**
       * Sent per connection, so a (re)connecting client can redraw everything it missed:
       * the revealed answer and, for a player, their own result...
       */
      readonly reveal?: {
        readonly questionIndex: number;
        readonly correctAnswer: string;
        readonly you?: YourResult;
      };
      /** ...and whether this player has already answered the current question. */
      readonly yourAnswer?: { readonly questionIndex: number };
    }
  | { readonly type: 'lobby.playerJoined'; readonly player: PublicPlayer }
  | {
      readonly type: 'round.started';
      readonly roundIndex: number;
      readonly roundTitle: string;
    }
  | {
      readonly type: 'question.ready';
      readonly questionIndex: number;
      readonly roundIndex: number;
      readonly roundTitle: string;
      /** Host only: what to read out. Players are told just the question number. */
      readonly question?: PublicQuestion;
    }
  | {
      readonly type: 'question.opened';
      readonly question: PublicQuestion;
      readonly deadline: number;
      readonly serverNow: number;
    }
  | { readonly type: 'answer.ack'; readonly questionIndex: number }
  | { readonly type: 'answers.progress'; readonly answered: number; readonly total: number }
  | { readonly type: 'question.closed'; readonly questionIndex: number }
  | {
      readonly type: 'answer.revealed';
      readonly questionIndex: number;
      readonly correctAnswer: string;
      readonly you?: YourResult;
    }
  | { readonly type: 'scoreboard.updated'; readonly standings: readonly Standing[] }
  | { readonly type: 'game.finished'; readonly podium: readonly Standing[] }
  | { readonly type: 'pong' }
  | { readonly type: 'error'; readonly code: ErrorCode; readonly message: string };

export type ServerMessageType = ServerMessage['type'];
