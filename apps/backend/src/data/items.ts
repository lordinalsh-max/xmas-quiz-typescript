import { z } from 'zod';
import { AnswerPayloadSchema, QuizInputSchema } from '@xmas-quiz/shared';
import type { GameState } from '../domain/gameState.ts';

/**
 * Items read back from DynamoDB are validated too. The DocumentClient returns
 * `Record<string, any>`; parsing turns that `any` into checked, precise types at the data
 * boundary instead of letting it leak through the codebase. A failure means corrupt data or a
 * schema change without a migration, so it throws DataIntegrityError (a bug, not user error).
 */

const Phase = <T extends string>(...phases: [T, ...T[]]) => z.enum(phases);

// `z.ZodType<GameState>` makes the compiler check that this schema produces exactly the domain
// type: if the domain union changes, this stops compiling until the schema is updated too.
export const GameStateSchema: z.ZodType<GameState> = z.union([
  z.object({ phase: z.literal('LOBBY') }),
  z.object({
    phase: z.literal('ROUND_INTRO'),
    roundIndex: z.number().int(),
    nextQuestionIndex: z.number().int(),
  }),
  z.object({ phase: z.literal('QUESTION_READY'), questionIndex: z.number().int() }),
  z.object({
    phase: Phase('QUESTION_OPEN', 'QUESTION_CLOSED'),
    questionIndex: z.number().int(),
    openedAt: z.number(),
    deadline: z.number(),
  }),
  z.object({
    phase: Phase('ANSWER_REVEALED', 'SCOREBOARD'),
    questionIndex: z.number().int(),
    openedAt: z.number(),
  }),
  z.object({ phase: z.literal('FINISHED') }),
]);

export const QuizItemSchema = z.object({
  quizId: z.string(),
  title: z.string(),
  questionCount: z.number().int(),
  createdAt: z.number(),
  updatedAt: z.number(),
  quiz: QuizInputSchema,
});
export type QuizItem = z.infer<typeof QuizItemSchema>;

export const QuizSummarySchema = QuizItemSchema.omit({ quiz: true });
export type QuizSummary = z.infer<typeof QuizSummarySchema>;

export const GameMetaSchema = z.object({
  gameId: z.string(),
  quizId: z.string(),
  quizTitle: z.string(),
  joinCode: z.string(),
  hostTokenHash: z.string(),
  state: GameStateSchema,
  version: z.number().int(),
  playerCount: z.number().int(),
  createdAt: z.number(),
  expiresAt: z.number(),
});
export type GameMeta = z.infer<typeof GameMetaSchema>;

export const SnapshotSchema = z.object({ quiz: QuizInputSchema });

export const PlayerItemSchema = z.object({
  playerId: z.string(),
  name: z.string(),
  tokenHash: z.string(),
  score: z.number(),
  joinedAt: z.number(),
});
export type PlayerItem = z.infer<typeof PlayerItemSchema>;

export const AnswerItemSchema = z.object({
  playerId: z.string(),
  questionIndex: z.number().int(),
  answer: AnswerPayloadSchema,
  receivedAt: z.number(),
});
export type AnswerItem = z.infer<typeof AnswerItemSchema>;

/** An answer as stored after the reveal transaction has marked it. */
export const MarkedAnswerItemSchema = AnswerItemSchema.extend({
  correct: z.boolean().optional(),
  points: z.number().optional(),
});
export type MarkedAnswerItem = z.infer<typeof MarkedAnswerItemSchema>;

export const ConnectionItemSchema = z.discriminatedUnion('role', [
  z.object({
    role: z.literal('host'),
    connectionId: z.string(),
    gameId: z.string(),
    connectedAt: z.number(),
  }),
  z.object({
    role: z.literal('player'),
    connectionId: z.string(),
    gameId: z.string(),
    playerId: z.string(),
    connectedAt: z.number(),
  }),
]);
export type Connection = z.infer<typeof ConnectionItemSchema>;

export class DataIntegrityError extends Error {
  override readonly name = 'DataIntegrityError';
}

export function parseItem<T>(schema: z.ZodType<T>, item: unknown, what: string): T {
  const result = schema.safeParse(item);
  if (!result.success) {
    throw new DataIntegrityError(`Invalid ${what} item: ${z.prettifyError(result.error)}`);
  }
  return result.data;
}

export const LibraryEntryItemSchema = z.object({
  folder: z.string(),
  name: z.string(),
  kind: z.enum(['image', 'audio']),
  key: z.string(),
  uploadedAt: z.number(),
});
