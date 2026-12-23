import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CreateGameResponse, JoinGameResponse } from '@xmas-quiz/shared';
import { createCreateGameHandler } from '../../src/handlers/createGame.ts';
import { handler as healthHandler } from '../../src/handlers/health.ts';
import { createJoinGameHandler } from '../../src/handlers/joinGame.ts';
import { createQuizApiHandler } from '../../src/handlers/quizApi.ts';
import { createConnectHandler } from '../../src/handlers/ws.ts';
import { sampleQuiz } from '../fixtures.ts';
import { createTestTable, type TestTable } from './support/dynamoLocal.ts';
import {
  createHarness,
  hostHeaders,
  httpEvent,
  parseBody,
  wsConnectEvent,
  type Harness,
} from './support/harness.ts';

let table: TestTable;
let h: Harness;
let quizApi: ReturnType<typeof createQuizApiHandler>;
let createGame: ReturnType<typeof createCreateGameHandler>;
let joinGame: ReturnType<typeof createJoinGameHandler>;

beforeAll(async () => {
  table = await createTestTable();
  h = createHarness(table);
  quizApi = createQuizApiHandler(() => h.deps);
  createGame = createCreateGameHandler(() => h.deps);
  joinGame = createJoinGameHandler(() => h.deps);
});
afterAll(() => table.drop());

async function createQuiz(): Promise<string> {
  const res = await quizApi(
    httpEvent({ routeKey: 'POST /quizzes', body: sampleQuiz, headers: hostHeaders }),
  );
  expect(res.statusCode).toBe(201);
  return (parseBody(res) as { quizId: string }).quizId;
}

async function startGame(): Promise<CreateGameResponse> {
  const quizId = await createQuiz();
  const res = await createGame(
    httpEvent({ routeKey: 'POST /games', body: { quizId }, headers: hostHeaders }),
  );
  expect(res.statusCode).toBe(201);
  return parseBody(res) as CreateGameResponse;
}

describe('GET /health', () => {
  it('returns ok', async () => {
    const res = await healthHandler();
    expect(res.statusCode).toBe(200);
    expect(parseBody(res)).toEqual({ ok: true, service: 'xmas-quiz' });
  });
});

describe('quiz API (host only)', () => {
  it.each([
    ['no header', {}],
    ['wrong passphrase', { 'x-host-key': 'humbug' }],
  ])('rejects requests with %s', async (_label, headers) => {
    const res = await quizApi(httpEvent({ routeKey: 'GET /quizzes', headers }));
    expect(res.statusCode).toBe(401);
    expect(parseBody(res)).toMatchObject({ error: { code: 'UNAUTHORISED' } });
  });

  it('creates, lists and fetches a quiz', async () => {
    const quizId = await createQuiz();

    const list = await quizApi(httpEvent({ routeKey: 'GET /quizzes', headers: hostHeaders }));
    expect(parseBody(list)).toMatchObject({
      quizzes: expect.arrayContaining([expect.objectContaining({ quizId })]) as unknown,
    });

    const one = await quizApi(
      httpEvent({
        routeKey: 'GET /quizzes/{quizId}',
        pathParameters: { quizId },
        headers: hostHeaders,
      }),
    );
    expect(one.statusCode).toBe(200);
    expect(parseBody(one)).toMatchObject({ quizId, quiz: sampleQuiz });
  });

  const putQuiz = (quizId: string, body: unknown, headers: Record<string, string> = hostHeaders) =>
    quizApi(
      httpEvent({ routeKey: 'PUT /quizzes/{quizId}', pathParameters: { quizId }, body, headers }),
    );

  it('updates a quiz', async () => {
    const quizId = await createQuiz();
    const changed = { ...sampleQuiz, title: 'Edited' };

    const res = await putQuiz(quizId, changed);
    expect(res.statusCode).toBe(200);
    expect(parseBody(res)).toMatchObject({ quizId, title: 'Edited' });
    expect((await h.deps.quizzes.get(quizId))?.quiz).toEqual(changed);
  });

  it('refuses an update that is invalid, for an unknown quiz, or without the passphrase', async () => {
    const quizId = await createQuiz();
    expect((await putQuiz(quizId, { title: '', rounds: [] })).statusCode).toBe(400);
    expect((await putQuiz('nope', sampleQuiz)).statusCode).toBe(404);
    expect((await putQuiz(quizId, sampleQuiz, {})).statusCode).toBe(401);
    expect((await h.deps.quizzes.get(quizId))?.quiz).toEqual(sampleQuiz);
  });

  it('returns 400 with a readable message for an invalid quiz', async () => {
    const res = await quizApi(
      httpEvent({
        routeKey: 'POST /quizzes',
        body: { title: '', rounds: [] },
        headers: hostHeaders,
      }),
    );
    expect(res.statusCode).toBe(400);
    expect(parseBody(res)).toMatchObject({
      error: { code: 'VALIDATION', message: expect.stringContaining('title') as unknown },
    });
  });

  it('returns 400 for a body that is not JSON', async () => {
    const res = await quizApi(
      httpEvent({ routeKey: 'POST /quizzes', rawBody: '{oops', headers: hostHeaders }),
    );
    expect(res.statusCode).toBe(400);
  });

  it('returns 404 for an unknown quiz', async () => {
    const res = await quizApi(
      httpEvent({
        routeKey: 'GET /quizzes/{quizId}',
        pathParameters: { quizId: 'nope' },
        headers: hostHeaders,
      }),
    );
    expect(res.statusCode).toBe(404);
  });
});

describe('POST /games', () => {
  it('creates a game with a valid join code and a host token', async () => {
    const game = await startGame();
    expect(game.joinCode).toMatch(/^[A-Z2-9]{5}$/);
    expect(game.hostToken).toBeTruthy();
    // Only the hash is stored.
    const meta = await h.deps.games.getMeta(game.gameId);
    expect(meta?.hostTokenHash).not.toBe(game.hostToken);
  });

  it('retries with a fresh join code when the first one is already taken', async () => {
    const quizId = await createQuiz();
    // Scripted randomness: game 1 gets AAAAA; game 2 draws AAAAA again (collision), then CCCCC.
    const draws = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1];
    const scripted = createCreateGameHandler(() => ({
      ...h.deps,
      ids: {
        ...h.deps.ids,
        uuid: h.deps.ids.uuid.bind(h.deps.ids),
        secretToken: () => 'tok',
        randomInt: () => draws.shift() ?? 0,
      },
    }));
    const create = async () =>
      parseBody(
        await scripted(
          httpEvent({ routeKey: 'POST /games', body: { quizId }, headers: hostHeaders }),
        ),
      ) as CreateGameResponse;

    expect((await create()).joinCode).toBe('AAAAA');
    expect((await create()).joinCode).toBe('CCCCC');
  });

  it('requires the host passphrase', async () => {
    const res = await createGame(httpEvent({ routeKey: 'POST /games', body: { quizId: 'x' } }));
    expect(res.statusCode).toBe(401);
  });

  it('returns 404 for an unknown quiz', async () => {
    const res = await createGame(
      httpEvent({ routeKey: 'POST /games', body: { quizId: 'missing' }, headers: hostHeaders }),
    );
    expect(res.statusCode).toBe(404);
  });
});

describe('POST /games/join', () => {
  const join = (joinCode: string, name: string) =>
    joinGame(httpEvent({ routeKey: 'POST /games/join', body: { joinCode, name } }));

  it('joins with a lower-case, spaced-out code and returns player credentials', async () => {
    const game = await startGame();
    const spaced = game.joinCode.toLowerCase().split('').join(' ');
    const res = await join(spaced, '  Nan  ');
    expect(res.statusCode).toBe(200);
    expect(parseBody(res)).toMatchObject({ gameId: game.gameId, name: 'Nan' });
  });

  it('tells a connected host straight away that someone joined', async () => {
    const game = await startGame();
    const connect = createConnectHandler(() => h.deps);
    await connect(
      wsConnectEvent('host-conn', { role: 'host', gameId: game.gameId, token: game.hostToken }),
    );

    const res = await join(game.joinCode, 'Grandad');
    const { playerId } = parseBody(res) as JoinGameResponse;
    expect(h.broadcaster.only('host-conn', 'lobby.playerJoined')).toEqual({
      type: 'lobby.playerJoined',
      player: { playerId, name: 'Grandad', score: 0, connected: false },
    });
  });

  it.each([
    ['unknown code', 'ZZZZZ', 'Bob', 404, 'CODE_NOT_FOUND'],
    ['malformed code', '12', 'Bob', 400, 'VALIDATION'],
    ['blank name', null, '   ', 400, 'VALIDATION'],
  ])('rejects %s', async (_label, code, name, status, errorCode) => {
    const game = await startGame();
    const res = await join(code ?? game.joinCode, name);
    expect(res.statusCode).toBe(status);
    expect(parseBody(res)).toMatchObject({ error: { code: errorCode } });
  });

  it('rejects a name already taken in this game, ignoring case', async () => {
    const game = await startGame();
    expect((await join(game.joinCode, 'Auntie Jo')).statusCode).toBe(200);
    const res = await join(game.joinCode, 'AUNTIE JO');
    expect(res.statusCode).toBe(409);
    expect(parseBody(res)).toMatchObject({ error: { code: 'NAME_TAKEN' } });
  });
});

describe('POST /media/upload-url (host only)', () => {
  const route = 'POST /media/upload-url';

  it('rejects requests without the host passphrase', async () => {
    const res = await quizApi(
      httpEvent({ routeKey: route, body: { contentType: 'image/gif', sizeBytes: 10 } }),
    );
    expect(res.statusCode).toBe(401);
  });

  it.each([
    ['an unsupported type', { contentType: 'text/html', sizeBytes: 10 }],
    ['an oversized file', { contentType: 'image/gif', sizeBytes: 100 * 1024 * 1024 }],
    ['no body', undefined],
  ])('refuses %s', async (_label, body) => {
    const res = await quizApi(httpEvent({ routeKey: route, body, headers: hostHeaders }));
    expect(res.statusCode).toBe(400);
    expect(parseBody(res)).toMatchObject({ error: { code: 'VALIDATION' } });
  });

  it('returns a signed form for a server-chosen key', async () => {
    const res = await quizApi(
      httpEvent({
        routeKey: route,
        body: { contentType: 'image/gif', sizeBytes: 1234 },
        headers: hostHeaders,
      }),
    );
    expect(res.statusCode).toBe(200);
    const body = parseBody(res) as { key: string; url: string; fields: Record<string, string> };
    expect(body.key).toMatch(/^media\/.+\.gif$/);
    expect(body.url).toBe('https://media.example.test/');
    expect(h.media.plans.at(-1)).toEqual({
      key: body.key,
      contentType: 'image/gif',
      maxBytes: 8 * 1024 * 1024,
    });
  });
});

describe('media library (host only)', () => {
  const get = () => quizApi(httpEvent({ routeKey: 'GET /media/library', headers: hostHeaders }));
  const add = (body: unknown) =>
    quizApi(httpEvent({ routeKey: 'POST /media/library', body, headers: hostHeaders }));
  const remove = (body: unknown) =>
    quizApi(httpEvent({ routeKey: 'POST /media/library/delete', body, headers: hostHeaders }));
  const names = async () =>
    (parseBody(await get()) as { entries: { folder: string; name: string; key: string }[] })
      .entries;

  it.each(['GET /media/library', 'POST /media/library', 'POST /media/library/delete'])(
    'refuses %s without the host passphrase',
    async (routeKey) => {
      const res = await quizApi(httpEvent({ routeKey, body: {} }));
      expect(res.statusCode).toBe(401);
    },
  );

  it.each([
    [
      'a clip key filed as an image',
      { folder: 'Films', name: 'Elf', kind: 'image', key: 'media/a.mp3' },
    ],
    [
      'a name with no letters or numbers',
      { folder: 'Films', name: '!!!', kind: 'image', key: 'media/a.gif' },
    ],
    ['no body', undefined],
  ])('refuses %s', async (_label, body) => {
    const res = await add(body);
    expect(res.statusCode).toBe(400);
    expect(parseBody(res)).toMatchObject({ error: { code: 'VALIDATION' } });
  });

  it('adds, replaces by normalised name, lists in folder order and removes entries', async () => {
    const before = (await names()).length;
    const first = await add({
      folder: 'Songs',
      name: 'Last Christmas - Wham!',
      kind: 'audio',
      key: 'media/s1.mp3',
    });
    expect(first.statusCode).toBe(201);
    expect(parseBody(first)).toMatchObject({
      name: 'Last Christmas - Wham!',
      uploadedAt: h.clock.time,
    });
    await add({ folder: 'Films', name: 'Home Alone', kind: 'image', key: 'media/f1.gif' });
    // Same folder and name once normalised: replaces the first upload rather than duplicating it.
    await add({ folder: 'films', name: 'home alone!', kind: 'image', key: 'media/f2.gif' });

    const entries = await names();
    expect(entries).toHaveLength(before + 2);
    expect(entries.map((e) => [e.folder, e.key])).toEqual([
      ['films', 'media/f2.gif'],
      ['Songs', 'media/s1.mp3'],
    ]);

    expect((await remove({ folder: 'Films', name: 'Home Alone' })).statusCode).toBe(204);
    expect((await names()).map((e) => e.key)).toEqual(['media/s1.mp3']);
    expect((await remove({ folder: 'Films' })).statusCode).toBe(400);
  });
});
