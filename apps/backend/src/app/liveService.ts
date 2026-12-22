import {
  ConnectQuerySchema,
  parseClientMessage,
  type AnswerPayload,
  type ErrorCode,
  type HostCommand,
  type QuizInput,
  type ServerMessage,
} from '@xmas-quiz/shared';
import type { Connection, GameMeta } from '../data/items.ts';
import { correctAnswerText } from '../domain/answerMatching.ts';
import {
  scoreQuestion,
  validateSubmission,
  yourResult,
  type AnswerResult,
} from '../domain/answers.ts';
import { currentQuestionIndex, layoutOf, transition } from '../domain/gameState.ts';
import { questionAt, toHostQuestion, toPlayerQuestion } from '../domain/quizNavigation.ts';
import { err, ok, type Result } from '../domain/result.ts';
import { podium, rankStandings } from '../domain/scoring.ts';
import { tokenMatchesHash } from '../security.ts';
import { sendToAll } from './broadcast.ts';
import type { AppDeps } from './deps.ts';
import { errorMessages } from './messages.ts';
import { toPublicGameState } from './views.ts';

export type ConnectError = 'UNAUTHORISED' | 'GAME_NOT_FOUND';

interface LoadedGame {
  readonly meta: GameMeta;
  readonly quiz: QuizInput;
}

/**
 * Everything that happens over the WebSocket. Framework-free: the Lambda handlers translate
 * API Gateway events into calls on this class, and the integration tests call the handlers
 * with a recording Broadcaster to observe exactly what each client would receive.
 */
export class LiveService {
  constructor(private readonly deps: AppDeps) {}

  // ------------------------------------------------------------ $connect

  async connect(
    connectionId: string,
    query: Record<string, string | undefined> | null | undefined,
  ): Promise<Result<Connection, ConnectError>> {
    const parsed = ConnectQuerySchema.safeParse(query ?? {});
    if (!parsed.success) return err('UNAUTHORISED');
    const q = parsed.data;

    const meta = await this.deps.games.getMeta(q.gameId);
    if (!meta) return err('GAME_NOT_FOUND');
    const now = this.deps.clock.now();

    if (q.role === 'host') {
      if (!tokenMatchesHash(q.token, meta.hostTokenHash)) return err('UNAUTHORISED');
      return ok(
        await this.deps.games.addConnection({ role: 'host', gameId: q.gameId, connectionId }, now),
      );
    }

    const player = await this.deps.games.getPlayer(q.gameId, q.playerId);
    if (!player || !tokenMatchesHash(q.token, player.tokenHash)) return err('UNAUTHORISED');
    return ok(
      await this.deps.games.addConnection(
        { role: 'player', gameId: q.gameId, connectionId, playerId: q.playerId },
        now,
      ),
    );
  }

  // --------------------------------------------------------- $disconnect

  async disconnect(connectionId: string): Promise<void> {
    await this.deps.games.removeConnection(connectionId);
  }

  // ------------------------------------------------------------ $default

  async handleMessage(
    connectionId: string,
    body: string | undefined,
    receivedAt: number,
  ): Promise<void> {
    const connection = await this.deps.games.getConnection(connectionId);
    if (!connection) {
      this.deps.log.warn('Message from unknown connection', { connectionId });
      return;
    }
    const message = parseClientMessage(body);
    if (!message) {
      await this.replyError(connection, 'BAD_MESSAGE');
      return;
    }

    // `message` is a discriminated union: in each case TypeScript knows exactly which fields
    // exist. ESLint's switch-exhaustiveness-check fails the build if a new type is unhandled.
    switch (message.type) {
      case 'ping':
        await this.reply(connection, { type: 'pong' });
        return;
      case 'sync':
        await this.sendState(connection);
        return;
      case 'player.submitAnswer':
        if (connection.role !== 'player') {
          await this.replyError(connection, 'NOT_ALLOWED');
          return;
        }
        await this.submitAnswer(connection, message.questionIndex, message.answer, receivedAt);
        return;
      case 'host.command':
        if (connection.role !== 'host') {
          await this.replyError(connection, 'NOT_ALLOWED');
          return;
        }
        await this.runHostCommand(connection, message.command, receivedAt);
        return;
    }
  }

  // ---------------------------------------------------------------- sync

  /**
   * The full picture for one connection — enough to redraw the screen after a reconnect,
   * including what was sent while the phone was asleep: the revealed answer, the player's own
   * result, and whether they already answered the current question.
   */
  private async sendState(connection: Connection): Promise<void> {
    const game = await this.load(connection);
    if (!game) return;
    const state = game.meta.state;
    const questionIndex = currentQuestionIndex(state);
    const [players, connections, mine] = await Promise.all([
      this.deps.games.listPlayers(connection.gameId),
      this.deps.games.listConnections(connection.gameId),
      connection.role === 'player' && questionIndex !== null
        ? this.deps.games.getAnswer(connection.gameId, questionIndex, connection.playerId)
        : Promise.resolve(null),
    ]);

    const entry = questionIndex === null ? null : questionAt(game.quiz, questionIndex);
    const reveal =
      state.phase === 'ANSWER_REVEALED' && entry
        ? {
            questionIndex: state.questionIndex,
            correctAnswer: correctAnswerText(entry.question),
            ...(connection.role === 'player' ? { you: yourResult(entry.question, mine) } : {}),
          }
        : null;

    await this.reply(connection, {
      type: 'game.state',
      state: toPublicGameState(game.meta, game.quiz, players, connections, connection.role),
      serverNow: this.deps.clock.now(),
      ...(reveal ? { reveal } : {}),
      ...(mine ? { yourAnswer: { questionIndex: mine.questionIndex } } : {}),
    });
  }

  // -------------------------------------------------------------- answers

  private async submitAnswer(
    connection: Extract<Connection, { role: 'player' }>,
    questionIndex: number,
    answer: AnswerPayload,
    receivedAt: number,
  ): Promise<void> {
    const game = await this.load(connection);
    if (!game) return;

    const entry = questionAt(game.quiz, questionIndex);
    if (!entry) {
      await this.replyError(connection, 'WRONG_QUESTION');
      return;
    }
    const valid = validateSubmission({
      state: game.meta.state,
      question: entry.question,
      questionIndex,
      answer,
      receivedAt,
    });
    if (!valid.ok) {
      await this.replyError(connection, valid.error);
      return;
    }

    const recorded = await this.deps.games.recordAnswer(
      connection.gameId,
      { playerId: connection.playerId, questionIndex, answer, receivedAt },
      receivedAt,
    );
    if (!recorded.ok) {
      await this.replyError(connection, recorded.error);
      return;
    }
    await this.reply(connection, { type: 'answer.ack', questionIndex });

    const [answered, connections] = await Promise.all([
      this.deps.games.countAnswers(connection.gameId, questionIndex),
      this.deps.games.listConnections(connection.gameId),
    ]);
    await sendToAll(this.deps, connections, () => ({
      type: 'answers.progress',
      answered,
      total: game.meta.playerCount,
    }));
  }

  // ---------------------------------------------------------- host commands

  private async runHostCommand(
    connection: Connection,
    command: HostCommand,
    receivedAt: number,
  ): Promise<void> {
    const game = await this.load(connection);
    if (!game) return;
    const { meta, quiz } = game;
    const current = meta.state;

    const moved = transition(current, command, { now: receivedAt, layout: layoutOf(quiz) });
    if (!moved.ok) {
      await this.replyError(connection, 'ILLEGAL_TRANSITION');
      return;
    }
    const next = moved.value;

    // Revealing scores the question and moves the game on in one atomic write.
    let results: AnswerResult[] = [];
    let saved: Result<number, 'CONFLICT'>;
    if (
      command === 'revealAnswer' &&
      (current.phase === 'QUESTION_OPEN' || current.phase === 'QUESTION_CLOSED')
    ) {
      const entry = questionAt(quiz, current.questionIndex);
      const answers = await this.deps.games.listAnswers(meta.gameId, current.questionIndex);
      results = entry ? scoreQuestion(entry.question, current.openedAt, answers) : [];
      saved = await this.deps.games.commitReveal(
        meta.gameId,
        meta.version,
        next,
        current.questionIndex,
        results,
      );
    } else {
      saved = await this.deps.games.saveState(meta.gameId, meta.version, next);
    }

    if (!saved.ok) {
      // Another host tab (or a retry) got there first: tell this tab and resync it.
      await this.replyError(connection, 'CONFLICT');
      await this.sendState(connection);
      return;
    }

    this.deps.log.info('Game advanced', {
      gameId: meta.gameId,
      command,
      from: current.phase,
      to: next.phase,
    });
    await this.announce({ ...meta, state: next, version: saved.value }, quiz, results);
  }

  /** Tells every client what just happened, tailored to what each one may see. */
  private async announce(
    meta: GameMeta,
    quiz: QuizInput,
    results: readonly AnswerResult[],
  ): Promise<void> {
    const connections = await this.deps.games.listConnections(meta.gameId);
    const state = meta.state;
    const everyone = (message: ServerMessage) => sendToAll(this.deps, connections, () => message);

    switch (state.phase) {
      case 'LOBBY':
        return;
      case 'ROUND_INTRO':
        return everyone({
          type: 'round.started',
          roundIndex: state.roundIndex,
          roundTitle: quiz.rounds[state.roundIndex]?.title ?? '',
        });
      case 'QUESTION_READY': {
        const entry = questionAt(quiz, state.questionIndex);
        if (!entry) return;
        return sendToAll(this.deps, connections, (c): ServerMessage => ({
          type: 'question.ready',
          questionIndex: entry.index,
          roundIndex: entry.roundIndex,
          roundTitle: entry.roundTitle,
          ...(c.role === 'host' ? { question: toHostQuestion(entry) } : {}),
        }));
      }
      case 'QUESTION_OPEN': {
        const entry = questionAt(quiz, state.questionIndex);
        if (!entry) return;
        const serverNow = this.deps.clock.now();
        return sendToAll(this.deps, connections, (c): ServerMessage => ({
          type: 'question.opened',
          question: c.role === 'host' ? toHostQuestion(entry) : toPlayerQuestion(entry),
          deadline: state.deadline,
          serverNow,
        }));
      }
      case 'QUESTION_CLOSED':
        return everyone({ type: 'question.closed', questionIndex: state.questionIndex });
      case 'ANSWER_REVEALED': {
        const entry = questionAt(quiz, state.questionIndex);
        const correctAnswer = entry ? correctAnswerText(entry.question) : '';
        const byPlayer = new Map(results.map((r) => [r.playerId, r]));
        return sendToAll(this.deps, connections, (c): ServerMessage => {
          const base = {
            type: 'answer.revealed',
            questionIndex: state.questionIndex,
            correctAnswer,
          } as const;
          if (c.role === 'host') return base;
          const mine = byPlayer.get(c.playerId);
          return {
            ...base,
            you: {
              correct: mine?.correct ?? false,
              points: mine?.points ?? 0,
              ...(mine?.parts ? { parts: mine.parts } : {}),
            },
          };
        });
      }
      case 'SCOREBOARD': {
        const standings = rankStandings(await this.deps.games.listPlayers(meta.gameId));
        return everyone({ type: 'scoreboard.updated', standings });
      }
      case 'FINISHED': {
        const standings = rankStandings(await this.deps.games.listPlayers(meta.gameId));
        return everyone({ type: 'game.finished', podium: podium(standings) });
      }
    }
  }

  // ------------------------------------------------------------- helpers

  private async load(connection: Connection): Promise<LoadedGame | null> {
    const [meta, quiz] = await Promise.all([
      this.deps.games.getMeta(connection.gameId),
      this.deps.games.getSnapshot(connection.gameId),
    ]);
    if (!meta || !quiz) {
      await this.replyError(connection, 'GAME_NOT_FOUND');
      return null;
    }
    return { meta, quiz };
  }

  private async reply(connection: Connection, message: ServerMessage): Promise<void> {
    await sendToAll(this.deps, [connection], () => message);
  }

  private replyError(connection: Connection, code: ErrorCode): Promise<void> {
    return this.reply(connection, { type: 'error', code, message: errorMessages[code] });
  }
}
