import { z } from 'zod';
import {
  CreateGameRequestSchema,
  JoinGameRequestSchema,
  generateJoinCode,
  playerNameKey,
  type CreateGameResponse,
  type JoinGameResponse,
} from '@xmas-quiz/shared';
import type { JoinError } from '../data/gameRepository.ts';
import { err, ok, type Result } from '../domain/result.ts';
import { hashToken } from '../security.ts';
import { sendToAll } from './broadcast.ts';
import type { AppDeps } from './deps.ts';
import type { ValidationFailure } from './quizService.ts';

/** With ~17 million codes and a handful of live games, one retry is already astronomically rare. */
const JOIN_CODE_ATTEMPTS = 5;

export type CreateGameError = ValidationFailure | { readonly code: 'QUIZ_NOT_FOUND' };
export type JoinGameError =
  ValidationFailure | { readonly code: 'CODE_NOT_FOUND' } | { readonly code: JoinError };

export class GameService {
  constructor(private readonly deps: AppDeps) {}

  async create(body: unknown): Promise<Result<CreateGameResponse, CreateGameError>> {
    const parsed = CreateGameRequestSchema.safeParse(body);
    if (!parsed.success) return err({ code: 'VALIDATION', message: z.prettifyError(parsed.error) });

    const quiz = await this.deps.quizzes.get(parsed.data.quizId);
    if (!quiz) return err({ code: 'QUIZ_NOT_FOUND' });

    const gameId = this.deps.ids.uuid();
    const hostToken = this.deps.ids.secretToken();

    for (let attempt = 1; attempt <= JOIN_CODE_ATTEMPTS; attempt += 1) {
      const joinCode = generateJoinCode((max) => this.deps.ids.randomInt(max));
      const created = await this.deps.games.create({
        gameId,
        quizId: quiz.quizId,
        quiz: quiz.quiz,
        joinCode,
        hostTokenHash: hashToken(hostToken),
        now: this.deps.clock.now(),
      });
      if (created.ok) {
        this.deps.log.info('Game created', { gameId, quizId: quiz.quizId, attempt });
        return ok({ gameId, joinCode, hostToken });
      }
      this.deps.log.warn('Join code collision, retrying', { attempt });
    }
    throw new Error(`Could not allocate a unique join code after ${JOIN_CODE_ATTEMPTS} attempts`);
  }

  async join(body: unknown): Promise<Result<JoinGameResponse, JoinGameError>> {
    const parsed = JoinGameRequestSchema.safeParse(body);
    if (!parsed.success) return err({ code: 'VALIDATION', message: z.prettifyError(parsed.error) });
    const { joinCode, name } = parsed.data;

    const gameId = await this.deps.games.findGameIdByCode(joinCode);
    if (!gameId) return err({ code: 'CODE_NOT_FOUND' });

    const playerId = this.deps.ids.uuid();
    const playerToken = this.deps.ids.secretToken();
    const added = await this.deps.games.addPlayer({
      gameId,
      playerId,
      name,
      nameKey: playerNameKey(name),
      tokenHash: hashToken(playerToken),
      now: this.deps.clock.now(),
    });
    if (!added.ok) return err({ code: added.error });

    // Let the host's lobby screen show the new name straight away.
    const connections = await this.deps.games.listConnections(gameId);
    await sendToAll(this.deps, connections, () => ({
      type: 'lobby.playerJoined',
      player: { playerId, name, score: 0, connected: false },
    }));

    this.deps.log.info('Player joined', { gameId, playerId });
    return ok({ gameId, playerId, playerToken, name });
  }
}
