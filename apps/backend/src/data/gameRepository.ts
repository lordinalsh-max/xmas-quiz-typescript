import {
  GetCommand,
  PutCommand,
  QueryCommand,
  TransactWriteCommand,
  UpdateCommand,
  paginateQuery,
  type DynamoDBDocumentClient,
  type QueryCommandInput,
} from '@aws-sdk/lib-dynamodb';
import type { QuizInput } from '@xmas-quiz/shared';
import type { AnswerResult } from '../domain/answers.ts';
import { initialState, type GameState } from '../domain/gameState.ts';
import { err, ok, type Result } from '../domain/result.ts';
import { isConditionalCheckFailed, transactionCancellationCodes } from './dynamo.ts';
import {
  AnswerItemSchema,
  ConnectionItemSchema,
  GameMetaSchema,
  MarkedAnswerItemSchema,
  PlayerItemSchema,
  SnapshotSchema,
  parseItem,
  type AnswerItem,
  type Connection,
  type GameMeta,
  type MarkedAnswerItem,
  type PlayerItem,
} from './items.ts';
import { gamePk, keys, skPrefix } from './keys.ts';

/** Finished games and join codes disappear two days after creation (DynamoDB TTL). */
export const GAME_TTL_SECONDS = 48 * 60 * 60;
/** API Gateway closes connections after 2 h; anything older is stale ($disconnect was missed). */
export const CONNECTION_TTL_SECONDS = 3 * 60 * 60;
/** Bounded by the reveal transaction: 1 + 2 items per player must stay ≤ 100. */
export const MAX_PLAYERS = 40;

const epochSeconds = (ms: number) => Math.floor(ms / 1000);

export interface NewGame {
  readonly gameId: string;
  readonly quizId: string;
  readonly quiz: QuizInput;
  readonly joinCode: string;
  readonly hostTokenHash: string;
  readonly now: number;
}

export interface NewPlayer {
  readonly gameId: string;
  readonly playerId: string;
  readonly name: string;
  readonly nameKey: string;
  readonly tokenHash: string;
  readonly now: number;
}

export type JoinError = 'GAME_NOT_FOUND' | 'GAME_FINISHED' | 'GAME_FULL' | 'NAME_TAKEN';

export type NewConnection =
  | { readonly role: 'host'; readonly gameId: string; readonly connectionId: string }
  | {
      readonly role: 'player';
      readonly gameId: string;
      readonly connectionId: string;
      readonly playerId: string;
    };

export class GameRepository {
  /** Snapshots never change after creation, so a warm Lambda can keep them in memory. */
  private readonly snapshotCache = new Map<string, QuizInput>();

  constructor(
    private readonly db: DynamoDBDocumentClient,
    private readonly tableName: string,
  ) {}

  // ---------------------------------------------------------------- games

  /**
   * AP4: creates the game, its join code and the quiz snapshot atomically. The join-code item
   * is conditional, so if the random code is already in use the whole transaction is rejected
   * and the caller simply tries another code.
   */
  async create(game: NewGame): Promise<Result<GameMeta, 'CODE_TAKEN'>> {
    const expiresAt = epochSeconds(game.now) + GAME_TTL_SECONDS;
    const meta: GameMeta = {
      gameId: game.gameId,
      quizId: game.quizId,
      quizTitle: game.quiz.title,
      joinCode: game.joinCode,
      hostTokenHash: game.hostTokenHash,
      state: initialState,
      version: 0,
      playerCount: 0,
      createdAt: game.now,
      expiresAt,
    };
    try {
      await this.db.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Put: {
                TableName: this.tableName,
                Item: { ...keys.joinCode(game.joinCode), gameId: game.gameId, expiresAt },
                ConditionExpression: 'attribute_not_exists(PK)',
              },
            },
            {
              Put: {
                TableName: this.tableName,
                Item: { ...keys.gameMeta(game.gameId), type: 'GAME', ...meta },
                ConditionExpression: 'attribute_not_exists(PK)',
              },
            },
            {
              Put: {
                TableName: this.tableName,
                Item: { ...keys.gameSnapshot(game.gameId), quiz: game.quiz, expiresAt },
              },
            },
          ],
        }),
      );
      return ok(meta);
    } catch (error) {
      if (transactionCancellationCodes(error)?.[0] === 'ConditionalCheckFailed') {
        return err('CODE_TAKEN');
      }
      throw error;
    }
  }

  /** AP5. */
  async findGameIdByCode(joinCode: string): Promise<string | null> {
    const { Item } = await this.db.send(
      new GetCommand({
        TableName: this.tableName,
        Key: keys.joinCode(joinCode),
        ConsistentRead: true,
      }),
    );
    const gameId: unknown = Item?.['gameId'];
    return typeof gameId === 'string' ? gameId : null;
  }

  /** Strongly consistent: the version read here is used for the next optimistic write. */
  async getMeta(gameId: string): Promise<GameMeta | null> {
    const { Item } = await this.db.send(
      new GetCommand({
        TableName: this.tableName,
        Key: keys.gameMeta(gameId),
        ConsistentRead: true,
      }),
    );
    return Item ? parseItem(GameMetaSchema, Item, 'game meta') : null;
  }

  async getSnapshot(gameId: string): Promise<QuizInput | null> {
    const cached = this.snapshotCache.get(gameId);
    if (cached) return cached;
    const { Item } = await this.db.send(
      new GetCommand({ TableName: this.tableName, Key: keys.gameSnapshot(gameId) }),
    );
    if (!Item) return null;
    const { quiz } = parseItem(SnapshotSchema, Item, 'snapshot');
    this.snapshotCache.set(gameId, quiz);
    return quiz;
  }

  /**
   * AP11: optimistic concurrency. Succeeds only if nobody else has advanced the game since we
   * read `expectedVersion`, so two host tabs pressing "next" can't skip a question.
   */
  async saveState(
    gameId: string,
    expectedVersion: number,
    state: GameState,
  ): Promise<Result<number, 'CONFLICT'>> {
    try {
      await this.db.send(new UpdateCommand(this.stateUpdate(gameId, expectedVersion, state)));
      return ok(expectedVersion + 1);
    } catch (error) {
      if (isConditionalCheckFailed(error)) return err('CONFLICT');
      throw error;
    }
  }

  /**
   * Reveal = state change + marking every answer + adding points, all in ONE transaction.
   * If the host's request is retried, the version check fails and nothing is applied twice:
   * nobody's score can be double-counted.
   */
  async commitReveal(
    gameId: string,
    expectedVersion: number,
    state: GameState,
    questionIndex: number,
    results: readonly AnswerResult[],
  ): Promise<Result<number, 'CONFLICT'>> {
    const update = this.stateUpdate(gameId, expectedVersion, state);
    try {
      await this.db.send(
        new TransactWriteCommand({
          TransactItems: [
            { Update: update },
            ...results.map((r) => ({
              Update: {
                TableName: this.tableName,
                Key: keys.answer(gameId, questionIndex, r.playerId),
                UpdateExpression: 'SET correct = :correct, points = :points',
                ExpressionAttributeValues: { ':correct': r.correct, ':points': r.points },
              },
            })),
            ...results
              .filter((r) => r.points > 0)
              .map((r) => ({
                Update: {
                  TableName: this.tableName,
                  Key: keys.player(gameId, r.playerId),
                  UpdateExpression: 'ADD score :points',
                  ConditionExpression: 'attribute_exists(PK)',
                  ExpressionAttributeValues: { ':points': r.points },
                },
              })),
          ],
        }),
      );
      return ok(expectedVersion + 1);
    } catch (error) {
      if (transactionCancellationCodes(error)?.[0] === 'ConditionalCheckFailed') {
        return err('CONFLICT');
      }
      throw error;
    }
  }

  private stateUpdate(gameId: string, expectedVersion: number, state: GameState) {
    return {
      TableName: this.tableName,
      Key: keys.gameMeta(gameId),
      UpdateExpression: 'SET #state = :state, #version = :next',
      ConditionExpression: '#version = :expected',
      ExpressionAttributeNames: { '#state': 'state', '#version': 'version' },
      ExpressionAttributeValues: {
        ':state': state,
        ':expected': expectedVersion,
        ':next': expectedVersion + 1,
      },
    };
  }

  // -------------------------------------------------------------- players

  /**
   * AP6: one transaction that (1) bumps the player count only if the game exists, isn't
   * finished and isn't full, (2) claims the name, (3) creates the player. Any failure rolls the
   * whole thing back, so the count and the name locks can never drift.
   */
  async addPlayer(player: NewPlayer): Promise<Result<PlayerItem, JoinError>> {
    const expiresAt = epochSeconds(player.now) + GAME_TTL_SECONDS;
    const item: PlayerItem = {
      playerId: player.playerId,
      name: player.name,
      tokenHash: player.tokenHash,
      score: 0,
      joinedAt: player.now,
    };
    try {
      await this.db.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Update: {
                TableName: this.tableName,
                Key: keys.gameMeta(player.gameId),
                UpdateExpression: 'ADD playerCount :one',
                ConditionExpression:
                  'attribute_exists(PK) AND #state.#phase <> :finished AND playerCount < :max',
                ExpressionAttributeNames: { '#state': 'state', '#phase': 'phase' },
                ExpressionAttributeValues: {
                  ':one': 1,
                  ':finished': 'FINISHED',
                  ':max': MAX_PLAYERS,
                },
              },
            },
            {
              Put: {
                TableName: this.tableName,
                Item: {
                  ...keys.playerName(player.gameId, player.nameKey),
                  playerId: player.playerId,
                  expiresAt,
                },
                ConditionExpression: 'attribute_not_exists(PK)',
              },
            },
            {
              Put: {
                TableName: this.tableName,
                Item: { ...keys.player(player.gameId, player.playerId), ...item, expiresAt },
                ConditionExpression: 'attribute_not_exists(PK)',
              },
            },
          ],
        }),
      );
      return ok(item);
    } catch (error) {
      const codes = transactionCancellationCodes(error);
      if (codes === null) throw error;
      if (codes[1] === 'ConditionalCheckFailed') return err('NAME_TAKEN');
      if (codes[0] === 'ConditionalCheckFailed')
        return err(await this.whyJoinFailed(player.gameId));
      throw error;
    }
  }

  /** A failed condition doesn't say which clause failed, so look at the game to explain it. */
  private async whyJoinFailed(gameId: string): Promise<JoinError> {
    const meta = await this.getMeta(gameId);
    if (!meta) return 'GAME_NOT_FOUND';
    if (meta.state.phase === 'FINISHED') return 'GAME_FINISHED';
    return 'GAME_FULL';
  }

  async getPlayer(gameId: string, playerId: string): Promise<PlayerItem | null> {
    const { Item } = await this.db.send(
      new GetCommand({
        TableName: this.tableName,
        Key: keys.player(gameId, playerId),
        ConsistentRead: true,
      }),
    );
    return Item ? parseItem(PlayerItemSchema, Item, 'player') : null;
  }

  /** AP14. Strongly consistent so a scoreboard straight after a reveal includes the new points. */
  async listPlayers(gameId: string): Promise<PlayerItem[]> {
    const items = await this.queryPrefix(gameId, skPrefix.player);
    return items.map((item) => parseItem(PlayerItemSchema, item, 'player'));
  }

  // -------------------------------------------------------------- answers

  /** AP12: at most one answer per player per question, enforced by the database. */
  async recordAnswer(
    gameId: string,
    answer: AnswerItem,
    now: number,
  ): Promise<Result<AnswerItem, 'ALREADY_ANSWERED'>> {
    try {
      await this.db.send(
        new PutCommand({
          TableName: this.tableName,
          Item: {
            ...keys.answer(gameId, answer.questionIndex, answer.playerId),
            ...answer,
            expiresAt: epochSeconds(now) + GAME_TTL_SECONDS,
          },
          ConditionExpression: 'attribute_not_exists(PK)',
        }),
      );
      return ok(answer);
    } catch (error) {
      if (isConditionalCheckFailed(error)) return err('ALREADY_ANSWERED');
      throw error;
    }
  }

  /** AP13. */
  async listAnswers(gameId: string, questionIndex: number): Promise<AnswerItem[]> {
    const items = await this.queryPrefix(gameId, skPrefix.answersFor(questionIndex));
    return items.map((item) => parseItem(AnswerItemSchema, item, 'answer'));
  }

  /** One player's answer (with its mark, once revealed) — used to resync a reconnecting phone. */
  async getAnswer(
    gameId: string,
    questionIndex: number,
    playerId: string,
  ): Promise<MarkedAnswerItem | null> {
    const { Item } = await this.db.send(
      new GetCommand({
        TableName: this.tableName,
        Key: keys.answer(gameId, questionIndex, playerId),
        ConsistentRead: true,
      }),
    );
    return Item ? parseItem(MarkedAnswerItemSchema, Item, 'answer') : null;
  }

  async countAnswers(gameId: string, questionIndex: number): Promise<number> {
    const { Count = 0 } = await this.db.send(
      new QueryCommand({
        ...this.prefixQuery(gameId, skPrefix.answersFor(questionIndex)),
        Select: 'COUNT',
      }),
    );
    return Count;
  }

  // ---------------------------------------------------------- connections

  /** AP8: the game-partition item (for broadcasts) and the lookup item, written together. */
  async addConnection(connection: NewConnection, now: number): Promise<Connection> {
    const item: Connection = { ...connection, connectedAt: now };
    const expiresAt = epochSeconds(now) + CONNECTION_TTL_SECONDS;
    await this.db.send(
      new TransactWriteCommand({
        TransactItems: [
          {
            Put: {
              TableName: this.tableName,
              Item: { ...keys.gameConnection(item.gameId, item.connectionId), ...item, expiresAt },
            },
          },
          {
            Put: {
              TableName: this.tableName,
              Item: { ...keys.connection(item.connectionId), ...item, expiresAt },
            },
          },
        ],
      }),
    );
    return item;
  }

  /** AP10 (and every incoming message): strongly consistent main-table read. */
  async getConnection(connectionId: string): Promise<Connection | null> {
    const { Item } = await this.db.send(
      new GetCommand({
        TableName: this.tableName,
        Key: keys.connection(connectionId),
        ConsistentRead: true,
      }),
    );
    return Item ? parseItem(ConnectionItemSchema, Item, 'connection') : null;
  }

  /** Removes both connection items. Returns what was removed, or null if already gone. */
  async removeConnection(connectionId: string): Promise<Connection | null> {
    const connection = await this.getConnection(connectionId);
    if (!connection) return null;
    await this.db.send(
      new TransactWriteCommand({
        TransactItems: [
          { Delete: { TableName: this.tableName, Key: keys.connection(connectionId) } },
          {
            Delete: {
              TableName: this.tableName,
              Key: keys.gameConnection(connection.gameId, connectionId),
            },
          },
        ],
      }),
    );
    return connection;
  }

  /** AP9: the hot path — every broadcast starts here. */
  async listConnections(gameId: string): Promise<Connection[]> {
    const items = await this.queryPrefix(gameId, skPrefix.connection);
    return items.map((item) => parseItem(ConnectionItemSchema, item, 'connection'));
  }

  // ------------------------------------------------------------- helpers

  private prefixQuery(gameId: string, prefix: string): QueryCommandInput {
    return {
      TableName: this.tableName,
      KeyConditionExpression: 'PK = :pk AND begins_with(SK, :prefix)',
      ExpressionAttributeValues: { ':pk': gamePk(gameId), ':prefix': prefix },
      ConsistentRead: true,
    };
  }

  /** Reads every page: a Query returns at most 1 MB at a time. */
  private async queryPrefix(gameId: string, prefix: string): Promise<Record<string, unknown>[]> {
    const items: Record<string, unknown>[] = [];
    for await (const page of paginateQuery({ client: this.db }, this.prefixQuery(gameId, prefix))) {
      items.push(...(page.Items ?? []));
    }
    return items;
  }
}
