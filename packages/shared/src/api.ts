import { z } from 'zod';
import { JoinCodeSchema } from './joinCode.ts';
import { PlayerNameSchema } from './player.ts';

/** REST request/response contracts, shared so the frontend and backend can't disagree. */

export const CreateGameRequestSchema = z.object({ quizId: z.string().min(1).max(64) });
export type CreateGameRequest = z.input<typeof CreateGameRequestSchema>;

export interface CreateGameResponse {
  readonly gameId: string;
  readonly joinCode: string;
  /** Shown to the host's browser once; only its hash is stored. */
  readonly hostToken: string;
}

export const JoinGameRequestSchema = z.object({
  joinCode: JoinCodeSchema,
  name: PlayerNameSchema,
});
export type JoinGameRequest = z.input<typeof JoinGameRequestSchema>;

export interface JoinGameResponse {
  readonly gameId: string;
  readonly playerId: string;
  readonly playerToken: string;
  readonly name: string;
}

export interface QuizSummaryResponse {
  readonly quizId: string;
  readonly title: string;
  readonly questionCount: number;
  readonly createdAt: number;
  readonly updatedAt: number;
}

export type ApiErrorCode =
  | 'VALIDATION'
  | 'UNAUTHORISED'
  | 'NOT_FOUND'
  | 'CODE_NOT_FOUND'
  | 'GAME_FINISHED'
  | 'GAME_FULL'
  | 'NAME_TAKEN'
  | 'INTERNAL';

export interface ApiError {
  readonly error: { readonly code: ApiErrorCode; readonly message: string };
}

/**
 * WebSocket connect query string. Browsers can't set headers on a WebSocket handshake, so the
 * credentials travel in the URL (over TLS in production). They are never logged.
 */
export const ConnectQuerySchema = z.discriminatedUnion('role', [
  z.object({ role: z.literal('host'), gameId: z.string().min(1), token: z.string().min(1) }),
  z.object({
    role: z.literal('player'),
    gameId: z.string().min(1),
    playerId: z.string().min(1),
    token: z.string().min(1),
  }),
]);
export type ConnectQuery = z.infer<typeof ConnectQuerySchema>;
