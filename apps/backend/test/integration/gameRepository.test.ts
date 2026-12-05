import { GetCommand, PutCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  GAME_TTL_SECONDS,
  GameRepository,
  MAX_PLAYERS,
  type NewPlayer,
} from '../../src/data/gameRepository.ts';
import { keys } from '../../src/data/keys.ts';
import type { GameState } from '../../src/domain/gameState.ts';
import { sampleQuiz } from '../fixtures.ts';
import { createTestTable, type TestTable } from './support/dynamoLocal.ts';

let table: TestTable;
let games: GameRepository;
let counter = 0;
const unique = (prefix: string) => `${prefix}-${String((counter += 1))}`;

beforeAll(async () => {
  table = await createTestTable();
  games = new GameRepository(table.db, table.tableName);
});
afterAll(() => table.drop());

async function newGame(now = 1_000_000) {
  const gameId = unique('game');
  const result = await games.create({
    gameId,
    quizId: 'quiz-1',
    quiz: sampleQuiz,
    joinCode: unique('CODE'),
    hostTokenHash: 'host-hash',
    now,
  });
  if (!result.ok) throw new Error('setup failed');
  return result.value;
}

const player = (gameId: string, name: string, overrides: Partial<NewPlayer> = {}): NewPlayer => ({
  gameId,
  playerId: unique('player'),
  name,
  nameKey: name.toLowerCase(),
  tokenHash: 'player-hash',
  now: 2_000_000,
  ...overrides,
});

describe('games (AP4, AP5, AP7)', () => {
  it('creates meta, snapshot and join code together', async () => {
    const meta = await newGame();
    expect(meta).toMatchObject({ state: { phase: 'LOBBY' }, version: 0, playerCount: 0 });
    expect(await games.findGameIdByCode(meta.joinCode)).toBe(meta.gameId);
    expect(await games.getMeta(meta.gameId)).toEqual(meta);
    expect(await games.getSnapshot(meta.gameId)).toEqual(sampleQuiz);
  });

  it('sets a TTL in epoch seconds two days out', async () => {
    const meta = await newGame(1_000_000);
    expect(meta.expiresAt).toBe(1_000 + GAME_TTL_SECONDS);
  });

  it('rejects a duplicate join code and writes nothing for the losing game', async () => {
    const first = await newGame();
    const result = await games.create({
      gameId: 'loser',
      quizId: 'quiz-1',
      quiz: sampleQuiz,
      joinCode: first.joinCode,
      hostTokenHash: 'x',
      now: 1,
    });
    expect(result).toEqual({ ok: false, error: 'CODE_TAKEN' });
    // The transaction rolled back: no orphaned meta or snapshot for the losing game.
    expect(await games.getMeta('loser')).toBeNull();
    expect(await games.getSnapshot('loser')).toBeNull();
    expect(await games.findGameIdByCode(first.joinCode)).toBe(first.gameId);
  });

  it('returns null for unknown codes and games', async () => {
    expect(await games.findGameIdByCode('ZZZZZ')).toBeNull();
    expect(await games.getMeta('missing')).toBeNull();
  });
});

describe('state transitions with optimistic concurrency (AP11)', () => {
  const intro: GameState = { phase: 'ROUND_INTRO', roundIndex: 0, nextQuestionIndex: 0 };

  it('saves when the version matches and bumps the version', async () => {
    const { gameId } = await newGame();
    expect(await games.saveState(gameId, 0, intro)).toEqual({ ok: true, value: 1 });
    expect(await games.getMeta(gameId)).toMatchObject({ state: intro, version: 1 });
  });

  it('rejects a stale version: two host tabs cannot both advance', async () => {
    const { gameId } = await newGame();
    const [a, b] = await Promise.all([
      games.saveState(gameId, 0, intro),
      games.saveState(gameId, 0, { phase: 'FINISHED' }),
    ]);
    expect([a.ok, b.ok].sort()).toEqual([false, true]);
    expect((await games.getMeta(gameId))?.version).toBe(1);
  });
});

describe('players (AP6, AP14)', () => {
  it('adds players and lists them', async () => {
    const { gameId } = await newGame();
    await games.addPlayer(player(gameId, 'Nan'));
    await games.addPlayer(player(gameId, 'Dad'));

    const players = await games.listPlayers(gameId);
    expect(players.map((p) => p.name).sort()).toEqual(['Dad', 'Nan']);
    expect(players.every((p) => p.score === 0)).toBe(true);
    expect((await games.getMeta(gameId))?.playerCount).toBe(2);
  });

  it('rejects a taken name and rolls back the player count', async () => {
    const { gameId } = await newGame();
    await games.addPlayer(player(gameId, 'Nan'));
    const result = await games.addPlayer(player(gameId, 'NAN', { nameKey: 'nan' }));
    expect(result).toEqual({ ok: false, error: 'NAME_TAKEN' });
    expect((await games.getMeta(gameId))?.playerCount).toBe(1);
    expect(await games.listPlayers(gameId)).toHaveLength(1);
  });

  it('explains why a join failed: unknown game, finished game, full game', async () => {
    expect(await games.addPlayer(player('no-such-game', 'A'))).toEqual({
      ok: false,
      error: 'GAME_NOT_FOUND',
    });

    const finished = await newGame();
    await games.saveState(finished.gameId, 0, { phase: 'FINISHED' });
    expect(await games.addPlayer(player(finished.gameId, 'A'))).toEqual({
      ok: false,
      error: 'GAME_FINISHED',
    });

    const full = await newGame();
    for (let i = 0; i < MAX_PLAYERS; i += 1) {
      const joined = await games.addPlayer(player(full.gameId, `P${String(i)}`));
      expect(joined.ok).toBe(true);
    }
    expect(await games.addPlayer(player(full.gameId, 'One too many'))).toEqual({
      ok: false,
      error: 'GAME_FULL',
    });
  });

  it('allows players to join mid-game', async () => {
    const { gameId } = await newGame();
    await games.saveState(gameId, 0, {
      phase: 'QUESTION_OPEN',
      questionIndex: 0,
      openedAt: 1,
      deadline: 2,
    });
    expect((await games.addPlayer(player(gameId, 'Late arrival'))).ok).toBe(true);
  });
});

describe('answers and reveal (AP12, AP13)', () => {
  async function gameWithPlayers() {
    const { gameId } = await newGame();
    const nan = player(gameId, 'Nan');
    const dad = player(gameId, 'Dad');
    await games.addPlayer(nan);
    await games.addPlayer(dad);
    const open: GameState = {
      phase: 'QUESTION_OPEN',
      questionIndex: 0,
      openedAt: 10_000,
      deadline: 30_000,
    };
    await games.saveState(gameId, 0, open);
    return { gameId, nan, dad };
  }

  it('records one answer per player per question', async () => {
    const { gameId, nan } = await gameWithPlayers();
    const answer = {
      playerId: nan.playerId,
      questionIndex: 0,
      answer: { kind: 'choice' as const, choiceIndex: 1 },
      receivedAt: 12_000,
    };
    expect((await games.recordAnswer(gameId, answer, 12_000)).ok).toBe(true);
    expect(await games.recordAnswer(gameId, { ...answer, receivedAt: 13_000 }, 13_000)).toEqual({
      ok: false,
      error: 'ALREADY_ANSWERED',
    });
    expect(await games.countAnswers(gameId, 0)).toBe(1);
    expect(await games.listAnswers(gameId, 0)).toEqual([answer]);
  });

  it('keeps answers to different questions apart', async () => {
    const { gameId, nan } = await gameWithPlayers();
    const base = { playerId: nan.playerId, answer: { kind: 'choice' as const, choiceIndex: 0 } };
    await games.recordAnswer(gameId, { ...base, questionIndex: 0, receivedAt: 1 }, 1);
    await games.recordAnswer(gameId, { ...base, questionIndex: 1, receivedAt: 2 }, 2);
    await games.recordAnswer(gameId, { ...base, questionIndex: 10, receivedAt: 3 }, 3);
    expect(await games.countAnswers(gameId, 1)).toBe(1);
    expect(await games.countAnswers(gameId, 10)).toBe(1);
  });

  it('commits a reveal atomically and never double-counts on retry', async () => {
    const { gameId, nan, dad } = await gameWithPlayers();
    const revealed: GameState = { phase: 'ANSWER_REVEALED', questionIndex: 0, openedAt: 10_000 };
    const results = [
      { playerId: nan.playerId, correct: true, points: 1400 },
      { playerId: dad.playerId, correct: false, points: 0 },
    ];
    for (const r of results) {
      await games.recordAnswer(
        gameId,
        {
          playerId: r.playerId,
          questionIndex: 0,
          answer: { kind: 'choice', choiceIndex: 0 },
          receivedAt: 1,
        },
        1,
      );
    }

    expect(await games.commitReveal(gameId, 1, revealed, 0, results)).toEqual({
      ok: true,
      value: 2,
    });
    // A retried request carries the old version and must change nothing.
    expect(await games.commitReveal(gameId, 1, revealed, 0, results)).toEqual({
      ok: false,
      error: 'CONFLICT',
    });

    const scores = Object.fromEntries(
      (await games.listPlayers(gameId)).map((p) => [p.playerId, p.score]),
    );
    expect(scores).toEqual({ [nan.playerId]: 1400, [dad.playerId]: 0 });
    expect(await games.getMeta(gameId)).toMatchObject({ state: revealed, version: 2 });

    const { Item } = await table.db.send(
      new GetCommand({ TableName: table.tableName, Key: keys.answer(gameId, 0, nan.playerId) }),
    );
    expect(Item).toMatchObject({ correct: true, points: 1400 });
  });

  it('applies no scores at all if the state write loses the race', async () => {
    const { gameId, nan } = await gameWithPlayers();
    await games.saveState(gameId, 1, { phase: 'FINISHED' }); // someone else moved on
    const result = await games.commitReveal(
      gameId,
      1,
      { phase: 'ANSWER_REVEALED', questionIndex: 0, openedAt: 0 },
      0,
      [{ playerId: nan.playerId, correct: true, points: 1500 }],
    );
    expect(result).toEqual({ ok: false, error: 'CONFLICT' });
    expect((await games.getPlayer(gameId, nan.playerId))?.score).toBe(0);
  });
});

describe('connections (AP8, AP9, AP10)', () => {
  it('stores, finds, lists and removes connections', async () => {
    const { gameId } = await newGame();
    await games.addConnection({ role: 'host', gameId, connectionId: 'c-host' }, 5_000);
    await games.addConnection(
      { role: 'player', gameId, connectionId: 'c-p1', playerId: 'p1' },
      5_000,
    );

    // Read-your-write straight after connecting: works because this is a main-table read.
    expect(await games.getConnection('c-p1')).toEqual({
      role: 'player',
      gameId,
      connectionId: 'c-p1',
      playerId: 'p1',
      connectedAt: 5_000,
    });
    expect((await games.listConnections(gameId)).map((c) => c.connectionId).sort()).toEqual([
      'c-host',
      'c-p1',
    ]);

    expect((await games.removeConnection('c-p1'))?.connectionId).toBe('c-p1');
    expect(await games.getConnection('c-p1')).toBeNull();
    expect((await games.listConnections(gameId)).map((c) => c.connectionId)).toEqual(['c-host']);
  });

  it('treats removing an unknown connection as a no-op', async () => {
    expect(await games.removeConnection('never-existed')).toBeNull();
  });

  it('reads every page when a partition holds more than 1 MB', async () => {
    const { gameId } = await newGame();
    // 40 items × ~30 KB ≈ 1.2 MB: more than one Query page (1 MB cap), so a repository that
    // ignored LastEvaluatedKey would return only part of the list.
    const padding = 'x'.repeat(30_000);
    await Promise.all(
      Array.from({ length: 40 }, (_, i) => {
        const connectionId = `c-${String(i).padStart(2, '0')}`;
        return table.db.send(
          new PutCommand({
            TableName: table.tableName,
            Item: {
              ...keys.gameConnection(gameId, connectionId),
              role: 'host',
              gameId,
              connectionId,
              connectedAt: 1,
              padding, // extra attribute: ignored (stripped) by the item schema on read
            },
          }),
        );
      }),
    );

    const firstPage = await table.db.send(
      new QueryCommand({
        TableName: table.tableName,
        KeyConditionExpression: 'PK = :pk AND begins_with(SK, :prefix)',
        ExpressionAttributeValues: { ':pk': `GAME#${gameId}`, ':prefix': 'CONN#' },
      }),
    );
    expect(firstPage.LastEvaluatedKey).toBeDefined(); // proves the data really spans pages

    const all = await games.listConnections(gameId);
    expect(all).toHaveLength(40);
    expect(all[0]).not.toHaveProperty('padding');
  });
});
