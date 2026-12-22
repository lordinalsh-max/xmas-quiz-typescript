import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type {
  CreateGameResponse,
  HostCommand,
  JoinGameResponse,
  QuizInput,
} from '@xmas-quiz/shared';
import { createCreateGameHandler } from '../../src/handlers/createGame.ts';
import { createJoinGameHandler } from '../../src/handlers/joinGame.ts';
import { createQuizApiHandler } from '../../src/handlers/quizApi.ts';
import {
  createConnectHandler,
  createDisconnectHandler,
  createMessageHandler,
} from '../../src/handlers/ws.ts';
import { ANSWER_GRACE_MS } from '../../src/domain/timing.ts';
import { sampleQuiz } from '../fixtures.ts';
import { createTestTable, type TestTable } from './support/dynamoLocal.ts';
import {
  createHarness,
  hostHeaders,
  httpEvent,
  parseBody,
  wsConnectEvent,
  wsEvent,
  type Harness,
} from './support/harness.ts';

/**
 * The full real-time flow, through the real Lambda handlers and DynamoDB Local. Only API
 * Gateway itself is replaced: the RecordingBroadcaster shows what each phone would receive.
 */

let table: TestTable;
let h: Harness;
let connect: ReturnType<typeof createConnectHandler>;
let disconnect: ReturnType<typeof createDisconnectHandler>;
let message: ReturnType<typeof createMessageHandler>;

beforeAll(async () => {
  table = await createTestTable();
});
afterAll(() => table.drop());

beforeEach(() => {
  h = createHarness(table);
  connect = createConnectHandler(() => h.deps);
  disconnect = createDisconnectHandler(() => h.deps);
  message = createMessageHandler(() => h.deps);
});

interface Lobby {
  game: CreateGameResponse;
  nan: JoinGameResponse;
  dad: JoinGameResponse;
}

let gameCounter = 0;

/** Host creates a quiz and game, two players join, and all three connect. */
async function setUpLobby(quiz: QuizInput = sampleQuiz): Promise<Lobby> {
  gameCounter += 1;
  const quizRes = await createQuizApiHandler(() => h.deps)(
    httpEvent({ routeKey: 'POST /quizzes', body: quiz, headers: hostHeaders }),
  );
  const { quizId } = parseBody(quizRes) as { quizId: string };
  const game = parseBody(
    await createCreateGameHandler(() => h.deps)(
      httpEvent({ routeKey: 'POST /games', body: { quizId }, headers: hostHeaders }),
    ),
  ) as CreateGameResponse;

  const joinAs = async (name: string) =>
    parseBody(
      await createJoinGameHandler(() => h.deps)(
        httpEvent({ routeKey: 'POST /games/join', body: { joinCode: game.joinCode, name } }),
      ),
    ) as JoinGameResponse;
  const nan = await joinAs('Nan');
  const dad = await joinAs('Dad');

  const c = (suffix: string) => `${suffix}-${String(gameCounter)}`;
  expect(
    await connect(
      wsConnectEvent(c('host'), { role: 'host', gameId: game.gameId, token: game.hostToken }),
    ),
  ).toEqual({ statusCode: 200 });
  for (const [id, p] of [
    [c('nan'), nan],
    [c('dad'), dad],
  ] as const) {
    const res = await connect(
      wsConnectEvent(id, {
        role: 'player',
        gameId: game.gameId,
        playerId: p.playerId,
        token: p.playerToken,
      }),
    );
    expect(res).toEqual({ statusCode: 200 });
  }
  h.broadcaster.sent.clear();
  return { game, nan, dad };
}

const ids = () => ({
  host: `host-${String(gameCounter)}`,
  nan: `nan-${String(gameCounter)}`,
  dad: `dad-${String(gameCounter)}`,
});

const command = (connectionId: string, cmd: HostCommand, at: number) =>
  message(wsEvent(connectionId, { type: 'host.command', command: cmd }, at));

const answer = (connectionId: string, questionIndex: number, ans: unknown, at: number) =>
  message(wsEvent(connectionId, { type: 'player.submitAnswer', questionIndex, answer: ans }, at));

describe('$connect', () => {
  it.each([
    ['no query string', {}, 401],
    ['wrong host token', { role: 'host', token: 'forged' }, 401],
    ['wrong player token', { role: 'player', playerId: 'PLAYER', token: 'forged' }, 401],
    ['unknown game', { role: 'host', gameId: 'no-such-game', token: 'x' }, 404],
  ])('rejects %s', async (_label, query, status) => {
    const { game, nan } = await setUpLobby();
    const q: Record<string, string> = { gameId: game.gameId, ...query };
    if (q['playerId'] === 'PLAYER') q['playerId'] = nan.playerId;
    const res = await connect(wsConnectEvent('intruder', _label === 'no query string' ? {} : q));
    expect(res).toEqual({ statusCode: status });
  });

  it("rejects a player using another player's id with their own token", async () => {
    const { game, nan, dad } = await setUpLobby();
    const res = await connect(
      wsConnectEvent('imposter', {
        role: 'player',
        gameId: game.gameId,
        playerId: dad.playerId,
        token: nan.playerToken,
      }),
    );
    expect(res).toEqual({ statusCode: 401 });
  });
});

describe('sync, ping and bad input', () => {
  it('sends the full game state on sync, with who is online', async () => {
    const { game } = await setUpLobby();
    await message(wsEvent(ids().nan, { type: 'sync' }));
    const { state } = h.broadcaster.only(ids().nan, 'game.state');
    expect(state).toMatchObject({
      gameId: game.gameId,
      joinCode: game.joinCode,
      phase: 'LOBBY',
      totalQuestions: 3,
      question: null,
    });
    expect(state.players.map((p) => [p.name, p.connected]).sort()).toEqual([
      ['Dad', true],
      ['Nan', true],
    ]);
  });

  it('answers ping with pong', async () => {
    await setUpLobby();
    await message(wsEvent(ids().dad, { type: 'ping' }));
    expect(h.broadcaster.take(ids().dad)).toEqual([{ type: 'pong' }]);
  });

  it.each(['not json', '{"type":"hack"}', undefined])('replies BAD_MESSAGE to %j', async (body) => {
    await setUpLobby();
    await message(wsEvent(ids().dad, body));
    expect(h.broadcaster.only(ids().dad, 'error').code).toBe('BAD_MESSAGE');
  });

  it('does not let a player run host commands', async () => {
    await setUpLobby();
    await command(ids().nan, 'startGame', 0);
    expect(h.broadcaster.only(ids().nan, 'error').code).toBe('NOT_ALLOWED');
  });

  it('does not let the host submit answers', async () => {
    await setUpLobby();
    await answer(ids().host, 0, { kind: 'choice', choiceIndex: 1 }, 0);
    expect(h.broadcaster.only(ids().host, 'error').code).toBe('NOT_ALLOWED');
  });

  it('ignores messages from connections it does not know', async () => {
    await message(wsEvent('ghost', { type: 'ping' }));
    expect(h.broadcaster.take('ghost')).toEqual([]);
  });
});

describe('a whole game', () => {
  it('plays from lobby to podium with live updates and correct scores', async () => {
    const { nan, dad } = await setUpLobby();
    const { host, nan: nanC, dad: dadC } = ids();
    const all = [host, nanC, dadC];
    const t0 = h.clock.time;

    // Start → round intro for everyone.
    await command(host, 'startGame', t0);
    for (const c of all) {
      expect(h.broadcaster.only(c, 'round.started')).toMatchObject({
        roundIndex: 0,
        roundTitle: 'Christmas Films',
      });
    }

    // The quizmaster gets the question to read out; players only learn its number.
    await command(host, 'showQuestion', t0 + 500);
    expect(h.broadcaster.only(host, 'question.ready')).toMatchObject({
      questionIndex: 0,
      question: { prompt: 'Which reindeer has a red nose?' },
    });
    for (const c of [nanC, dadC]) {
      expect(h.broadcaster.only(c, 'question.ready')).toEqual({
        type: 'question.ready',
        questionIndex: 0,
        roundIndex: 0,
        roundTitle: 'Christmas Films',
      });
    }

    // Open Q0 (20 s limit). Players can answer now, but still aren't shown the question.
    await command(host, 'openQuestion', t0 + 1_000);
    for (const c of all) {
      const opened = h.broadcaster.only(c, 'question.opened');
      expect(opened.deadline).toBe(t0 + 1_000 + 20_000);
      expect(opened.question).toMatchObject({
        index: 0,
        choices: ['Dasher', 'Rudolph', 'Blitzen'],
      });
      expect(opened.question.prompt).toBe(
        c === host ? 'Which reindeer has a red nose?' : undefined,
      );
      expect(JSON.stringify(opened)).not.toContain('correctIndex');
    }

    // Nan answers correctly after 5 s; Dad answers wrongly after 2 s.
    await answer(nanC, 0, { kind: 'choice', choiceIndex: 1 }, t0 + 6_000);
    expect(h.broadcaster.only(nanC, 'answer.ack')).toEqual({
      type: 'answer.ack',
      questionIndex: 0,
    });
    expect(h.broadcaster.only(host, 'answers.progress')).toEqual({
      type: 'answers.progress',
      answered: 1,
      total: 2,
    });
    await answer(dadC, 0, { kind: 'choice', choiceIndex: 0 }, t0 + 3_000);
    expect(h.broadcaster.only(host, 'answers.progress')).toMatchObject({ answered: 2 });

    // Changing your mind isn't allowed.
    await answer(nanC, 0, { kind: 'choice', choiceIndex: 2 }, t0 + 7_000);
    expect(h.broadcaster.take(nanC, 'error').map((e) => e.code)).toEqual(['ALREADY_ANSWERED']);

    // Reveal: each player is told their own result.
    await command(host, 'revealAnswer', t0 + 25_000);
    expect(h.broadcaster.only(nanC, 'answer.revealed')).toEqual({
      type: 'answer.revealed',
      questionIndex: 0,
      correctAnswer: 'Rudolph',
      you: { correct: true, points: 75 }, // 1 + 99 × (1 − 5/20), rounded
    });
    expect(h.broadcaster.only(dadC, 'answer.revealed').you).toEqual({ correct: false, points: 0 });
    expect(h.broadcaster.only(host, 'answer.revealed')).not.toHaveProperty('you');

    await command(host, 'showScoreboard', t0 + 26_000);
    expect(
      h.broadcaster
        .only(dadC, 'scoreboard.updated')
        .standings.map((s) => [s.name, s.score, s.rank]),
    ).toEqual([
      ['Nan', 75, 1],
      ['Dad', 0, 2],
    ]);

    // Q1 is in the same round: `next` goes straight to reading it out (no round intro).
    await command(host, 'next', t0 + 27_000);
    expect(h.broadcaster.only(nanC, 'question.ready').questionIndex).toBe(1);
    await command(host, 'openQuestion', t0 + 30_000); // 30 s limit
    expect(h.broadcaster.only(nanC, 'question.opened').question.index).toBe(1);
    expect(h.broadcaster.take(nanC, 'round.started')).toEqual([]);

    // Free text with a typo still counts; Dad answers at the buzzer, inside the grace period.
    await answer(dadC, 1, { kind: 'text', text: 'charles dikens' }, t0 + 30_000 + 15_000);
    await answer(nanC, 1, { kind: 'text', text: 'Shakespeare' }, t0 + 30_000 + 1_000);
    const late = t0 + 30_000 + 30_000 + ANSWER_GRACE_MS + 1;
    await answer(nanC, 1, { kind: 'text', text: 'Dickens' }, late);
    // Pure validation (deadline) runs before the database's duplicate check, so this late
    // second attempt is reported as TOO_LATE without a write being attempted.
    expect(h.broadcaster.take(nanC, 'error').map((e) => e.code)).toEqual(['TOO_LATE']);

    await command(host, 'closeQuestion', t0 + 61_000);
    expect(h.broadcaster.only(nanC, 'question.closed')).toEqual({
      type: 'question.closed',
      questionIndex: 1,
    });
    await command(host, 'revealAnswer', t0 + 62_000);
    expect(h.broadcaster.only(dadC, 'answer.revealed').you).toEqual({
      correct: true,
      points: 51,
    });

    // Skip the scoreboard: `next` crosses into round 2 via an intro.
    await command(host, 'next', t0 + 63_000);
    expect(h.broadcaster.only(dadC, 'round.started')).toMatchObject({
      roundIndex: 1,
      roundTitle: 'Music',
    });
    await command(host, 'showQuestion', t0 + 63_500);
    await command(host, 'openQuestion', t0 + 64_000);
    await answer(nanC, 2, { kind: 'choice', choiceIndex: 0 }, t0 + 64_000); // instant: full marks
    await command(host, 'revealAnswer', t0 + 70_000);
    await command(host, 'next', t0 + 71_000); // no questions left → finished

    const { podium } = h.broadcaster.only(nanC, 'game.finished');
    expect(podium.map((s) => [s.name, s.score, s.rank])).toEqual([
      ['Nan', 75 + 100, 1],
      ['Dad', 51, 2],
    ]);
    const stored = await h.deps.games.listPlayers(
      (await h.deps.games.getConnection(nanC))?.gameId ?? '',
    );
    expect(Object.fromEntries(stored.map((p) => [p.playerId, p.score]))).toEqual({
      [nan.playerId]: 175,
      [dad.playerId]: 51,
    });
  });
});

describe('answer timing and phase rules', () => {
  async function openFirstQuestion() {
    const lobby = await setUpLobby();
    const t0 = h.clock.time;
    await command(ids().host, 'startGame', t0);
    await command(ids().host, 'showQuestion', t0);
    await command(ids().host, 'openQuestion', t0);
    h.broadcaster.sent.clear();
    return { ...lobby, t0 };
  }

  it('rejects an answer after the deadline plus grace', async () => {
    const { t0 } = await openFirstQuestion();
    await answer(
      ids().nan,
      0,
      { kind: 'choice', choiceIndex: 1 },
      t0 + 20_000 + ANSWER_GRACE_MS + 1,
    );
    expect(h.broadcaster.only(ids().nan, 'error').code).toBe('TOO_LATE');
  });

  it('rejects an answer to a question that is not the open one', async () => {
    const { t0 } = await openFirstQuestion();
    await answer(ids().nan, 1, { kind: 'text', text: 'Dickens' }, t0 + 1);
    expect(h.broadcaster.only(ids().nan, 'error').code).toBe('WRONG_QUESTION');
  });

  it('rejects answers once the host has closed the question', async () => {
    const { t0 } = await openFirstQuestion();
    await command(ids().host, 'closeQuestion', t0 + 1);
    await answer(ids().nan, 0, { kind: 'choice', choiceIndex: 1 }, t0 + 2);
    expect(h.broadcaster.only(ids().nan, 'error').code).toBe('NOT_ACCEPTING_ANSWERS');
  });

  it('rejects an illegal host command with a clear error', async () => {
    await setUpLobby();
    await command(ids().host, 'revealAnswer', 0);
    expect(h.broadcaster.only(ids().host, 'error').code).toBe('ILLEGAL_TRANSITION');
  });

  it('lets only one of two simultaneous host commands win, and resyncs the loser', async () => {
    await setUpLobby();
    const { game } = { game: await h.deps.games.getConnection(ids().host) };
    // A second host tab on the same game.
    const meta = await h.deps.games.getMeta(game?.gameId ?? '');
    expect(meta).not.toBeNull();
    await h.deps.games.addConnection(
      { role: 'host', gameId: meta?.gameId ?? '', connectionId: 'host-tab-2' },
      0,
    );

    await Promise.all([command(ids().host, 'startGame', 1), command('host-tab-2', 'startGame', 1)]);

    const errors = [
      ...h.broadcaster.take(ids().host, 'error'),
      ...h.broadcaster.take('host-tab-2', 'error'),
    ];
    // Exactly one tab lost: either the optimistic write conflicted, or it read the new state
    // and the command became illegal. Either way the game advanced exactly once.
    expect(errors).toHaveLength(1);
    expect(['CONFLICT', 'ILLEGAL_TRANSITION']).toContain(errors[0]?.code);
    expect((await h.deps.games.getMeta(meta?.gameId ?? ''))?.version).toBe(1);
  });
});

describe('reading the question out (before answers open)', () => {
  const pictureQuiz: QuizInput = {
    title: 'Pictures',
    rounds: [
      {
        title: 'Films',
        questions: [
          {
            kind: 'multipleChoice',
            prompt: 'Which film is this?',
            choices: ['Elf', 'Home Alone'],
            correctIndex: 0,
            image: { key: 'media/elf.gif' },
            timeLimitSeconds: 20,
          },
        ],
      },
    ],
  };

  async function readFirstQuestion() {
    const lobby = await setUpLobby(pictureQuiz);
    await command(ids().host, 'startGame', 0);
    await command(ids().host, 'showQuestion', 0);
    return lobby;
  }

  it('rejects an answer sent early', async () => {
    await readFirstQuestion();
    await answer(ids().nan, 0, { kind: 'choice', choiceIndex: 0 }, 1);
    expect(h.broadcaster.only(ids().nan, 'error').code).toBe('NOT_ACCEPTING_ANSWERS');
  });

  it('keeps choices and picture from players until answers open', async () => {
    await readFirstQuestion();
    await message(wsEvent(ids().nan, { type: 'sync' }));
    const before = JSON.stringify(h.broadcaster.take(ids().nan));
    expect(before).not.toContain('Home Alone');
    expect(before).not.toContain('elf.gif');

    await command(ids().host, 'openQuestion', 0);
    expect(h.broadcaster.only(ids().nan, 'question.opened').question).toMatchObject({
      choices: ['Elf', 'Home Alone'],
      image: { url: '/media/elf.gif' },
    });
  });

  it('resyncs the host with the question and a player with only its number', async () => {
    await readFirstQuestion();
    await message(wsEvent(ids().host, { type: 'sync' }));
    await message(wsEvent(ids().nan, { type: 'sync' }));
    const common = {
      phase: 'QUESTION_READY',
      questionIndex: 0,
      roundTitle: 'Films',
      deadline: null,
    };
    expect(h.broadcaster.only(ids().host, 'game.state').state).toMatchObject({
      ...common,
      question: { prompt: 'Which film is this?' },
    });
    expect(h.broadcaster.only(ids().nan, 'game.state').state).toMatchObject({
      ...common,
      question: null,
    });
  });

  it('never sends a player the question text, in any phase', async () => {
    await setUpLobby(pictureQuiz);
    const steps: HostCommand[] = [
      'startGame',
      'showQuestion',
      'openQuestion',
      'closeQuestion',
      'revealAnswer',
      'showScoreboard',
      'next',
    ];
    for (const step of steps) {
      await command(ids().host, step, 0);
      await message(wsEvent(ids().nan, { type: 'sync' }));
    }
    const received = h.broadcaster.take(ids().nan);
    expect(received.at(-1)).toMatchObject({ type: 'game.state', state: { phase: 'FINISHED' } });
    expect(JSON.stringify(received)).not.toContain('Which film is this?');
  });
});

describe('disconnects', () => {
  it('removes the connection on $disconnect and stops sending to it', async () => {
    await setUpLobby();
    expect(await disconnect(wsEvent(ids().dad))).toEqual({ statusCode: 200 });
    await command(ids().host, 'startGame', 0);
    expect(h.broadcaster.take(ids().dad)).toEqual([]);
    expect(h.broadcaster.take(ids().nan, 'round.started')).toHaveLength(1);
  });

  it('cleans up a connection API Gateway reports as gone', async () => {
    await setUpLobby();
    h.broadcaster.gone.add(ids().dad); // phone died without a $disconnect
    await command(ids().host, 'startGame', 0);
    expect(await h.deps.games.getConnection(ids().dad)).toBeNull();
    expect(h.broadcaster.take(ids().nan, 'round.started')).toHaveLength(1);
  });

  it('lets a player reconnect with the same credentials and resync', async () => {
    const { game, nan } = await setUpLobby();
    await disconnect(wsEvent(ids().nan));
    const res = await connect(
      wsConnectEvent('nan-new-phone', {
        role: 'player',
        gameId: game.gameId,
        playerId: nan.playerId,
        token: nan.playerToken,
      }),
    );
    expect(res).toEqual({ statusCode: 200 });
    await message(wsEvent('nan-new-phone', { type: 'sync' }));
    expect(h.broadcaster.only('nan-new-phone', 'game.state').state.phase).toBe('LOBBY');
  });
});

describe('resync after a phone sleeps (game.state carries what was missed)', () => {
  /** Simulates a phone waking up: a new connection with the same credentials, then sync. */
  async function rejoin(gameId: string, player: JoinGameResponse, connectionId: string) {
    await connect(
      wsConnectEvent(connectionId, {
        role: 'player',
        gameId,
        playerId: player.playerId,
        token: player.playerToken,
      }),
    );
    await message(wsEvent(connectionId, { type: 'sync' }));
    return h.broadcaster.only(connectionId, 'game.state');
  }

  it('tells a player who answered before sleeping that their answer is in', async () => {
    const { game, nan } = await setUpLobby();
    const t0 = h.clock.time;
    await command(ids().host, 'startGame', t0);
    await command(ids().host, 'showQuestion', t0);
    await command(ids().host, 'openQuestion', t0);
    await answer(ids().nan, 0, { kind: 'choice', choiceIndex: 1 }, t0 + 1_000);
    await disconnect(wsEvent(ids().nan));

    const state = await rejoin(game.gameId, nan, 'nan-awake');
    expect(state.state.phase).toBe('QUESTION_OPEN');
    expect(state.yourAnswer).toEqual({ questionIndex: 0 });
    expect(state.reveal).toBeUndefined();
  });

  it('does not claim an answer for a player who has not answered', async () => {
    const { game, dad } = await setUpLobby();
    await command(ids().host, 'startGame', 0);
    await command(ids().host, 'showQuestion', 0);
    await command(ids().host, 'openQuestion', 0);
    const state = await rejoin(game.gameId, dad, 'dad-awake');
    expect(state.yourAnswer).toBeUndefined();
  });

  it('gives a player who slept through the reveal the answer and their own result', async () => {
    const { game, nan, dad } = await setUpLobby();
    const t0 = h.clock.time;
    await command(ids().host, 'startGame', t0);
    await command(ids().host, 'showQuestion', t0);
    await command(ids().host, 'openQuestion', t0);
    await answer(ids().nan, 0, { kind: 'choice', choiceIndex: 1 }, t0 + 5_000);
    await disconnect(wsEvent(ids().nan));
    await disconnect(wsEvent(ids().dad));
    await command(ids().host, 'revealAnswer', t0 + 25_000);

    const nanState = await rejoin(game.gameId, nan, 'nan-awake');
    expect(nanState.reveal).toEqual({
      questionIndex: 0,
      correctAnswer: 'Rudolph',
      you: { correct: true, points: 75 },
    });
    // Dad never answered: told so, rather than left guessing.
    const dadState = await rejoin(game.gameId, dad, 'dad-awake');
    expect(dadState.reveal?.you).toEqual({ correct: false, points: 0 });
    expect(dadState.yourAnswer).toBeUndefined();

    // The host gets the answer but no personal result.
    await message(wsEvent(ids().host, { type: 'sync' }));
    const hostState = h.broadcaster.only(ids().host, 'game.state');
    expect(hostState.reveal).toEqual({ questionIndex: 0, correctAnswer: 'Rudolph' });
  });
});

describe('song questions', () => {
  const songQuiz: QuizInput = {
    title: 'Name that tune',
    rounds: [
      {
        title: 'Music',
        questions: [
          {
            kind: 'song',
            prompt: 'Name that tune!',
            audio: { key: 'media/last-christmas.mp3' },
            acceptedTitles: ['Last Christmas'],
            acceptedArtists: ['Wham!', 'George Michael'],
            timeLimitSeconds: 20,
          },
        ],
      },
    ],
  };

  it('sends the clip URL to the host only, and the answers to nobody', async () => {
    await setUpLobby(songQuiz);
    await command(ids().host, 'startGame', 0);
    await command(ids().host, 'showQuestion', 0);
    await command(ids().host, 'openQuestion', 0);
    const toHost = h.broadcaster.only(ids().host, 'question.opened');
    expect(toHost.question).toMatchObject({
      kind: 'song',
      audio: { url: '/media/last-christmas.mp3' },
    });
    const toPlayer = h.broadcaster.only(ids().nan, 'question.opened');
    expect(toPlayer.question).not.toHaveProperty('audio');
    expect(JSON.stringify([toHost, toPlayer])).not.toContain('Wham');
  });

  it('rejects a song answer with both parts empty', async () => {
    await setUpLobby(songQuiz);
    const t0 = h.clock.time;
    await command(ids().host, 'startGame', t0);
    await command(ids().host, 'showQuestion', t0);
    await command(ids().host, 'openQuestion', t0);
    h.broadcaster.sent.clear();
    await answer(ids().nan, 0, { kind: 'song', title: ' ', artist: '' }, t0 + 1_000);
    expect(h.broadcaster.only(ids().nan, 'error')).toMatchObject({ code: 'INVALID_ANSWER' });
  });

  it('marks title and artist separately, with half points for half an answer', async () => {
    const { game, nan } = await setUpLobby(songQuiz);
    const t0 = h.clock.time;
    await command(ids().host, 'startGame', t0);
    await command(ids().host, 'showQuestion', t0);
    await command(ids().host, 'openQuestion', t0);
    // Nan knows the title only; Dad gets both (with a typo in the title).
    await answer(ids().nan, 0, { kind: 'song', title: 'last christmas', artist: '' }, t0 + 5_000);
    await answer(
      ids().dad,
      0,
      { kind: 'song', title: 'Last Chrismas', artist: 'george michael' },
      t0 + 10_000,
    );
    h.broadcaster.sent.clear();
    await command(ids().host, 'revealAnswer', t0 + 12_000);

    // (1 + 99 × 15/20) / 2 = 37.6 → 38.
    expect(h.broadcaster.only(ids().nan, 'answer.revealed')).toEqual({
      type: 'answer.revealed',
      questionIndex: 0,
      correctAnswer: 'Last Christmas by Wham!',
      you: { correct: false, points: 38, parts: { title: true, artist: false } },
    });
    expect(h.broadcaster.only(ids().dad, 'answer.revealed').you).toEqual({
      correct: true,
      points: 51,
      parts: { title: true, artist: true },
    });

    // A phone that reconnects after the reveal sees the same halves.
    await disconnect(wsEvent(ids().nan));
    await connect(
      wsConnectEvent('nan-back', {
        role: 'player',
        gameId: game.gameId,
        playerId: nan.playerId,
        token: nan.playerToken,
      }),
    );
    await message(wsEvent('nan-back', { type: 'sync' }));
    expect(h.broadcaster.only('nan-back', 'game.state').reveal?.you).toEqual({
      correct: false,
      points: 38,
      parts: { title: true, artist: false },
    });

    await command(ids().host, 'showScoreboard', t0 + 13_000);
    const standings = h.broadcaster.only(ids().host, 'scoreboard.updated').standings;
    expect(standings.map((s) => [s.name, s.score])).toEqual([
      ['Dad', 51],
      ['Nan', 38],
    ]);
  });
});
