import { describe, expect, it } from '@jest/globals';
import type { PublicGameState, PublicQuestion, ServerMessage } from '@xmas-quiz/shared';
import { gameReducer, initialGameView, type GameView } from './gameReducer.ts';

const question: PublicQuestion = {
  kind: 'multipleChoice',
  index: 0,
  roundIndex: 0,
  roundTitle: 'Films',
  prompt: 'Which reindeer has a red nose?',
  choices: ['Dasher', 'Rudolph'],
  timeLimitSeconds: 20,
};

const server = (state: GameView, message: ServerMessage, receivedAt = 1_000): GameView =>
  gameReducer(state, { type: 'server', message, receivedAt });

const gameState = (overrides: Partial<PublicGameState> = {}): PublicGameState => ({
  gameId: 'g',
  joinCode: 'ACDEF',
  quizTitle: 'Family Quiz',
  phase: 'LOBBY',
  roundIndex: null,
  roundTitle: null,
  totalQuestions: 3,
  questionIndex: null,
  question: null,
  deadline: null,
  players: [{ playerId: 'p1', name: 'Nan', score: 0, connected: true }],
  ...overrides,
});

describe('gameReducer', () => {
  it('adopts the full state on sync and measures the clock offset', () => {
    const view = server(
      initialGameView,
      { type: 'game.state', state: gameState(), serverNow: 5_000 },
      3_000,
    );
    expect(view).toMatchObject({
      synced: true,
      joinCode: 'ACDEF',
      phase: 'LOBBY',
      clockOffsetMs: 2_000,
    });
    expect(view.players).toHaveLength(1);
  });

  it('adds a newly joined player once', () => {
    const player = { playerId: 'p2', name: 'Dad', score: 0, connected: false };
    let view = server(initialGameView, { type: 'lobby.playerJoined', player });
    view = server(view, { type: 'lobby.playerJoined', player });
    expect(view.players).toEqual([player]);
  });

  it('announces a question by number only, clearing everything about the last one', () => {
    const before: GameView = {
      ...initialGameView,
      phase: 'ANSWER_REVEALED',
      questionIndex: 0,
      question,
      progress: { answered: 1, total: 2 },
      myAnswer: { questionIndex: 0, answer: { kind: 'choice', choiceIndex: 0 }, acked: true },
      reveal: { questionIndex: 0, correctAnswer: 'x' },
    };
    const view = server(before, {
      type: 'question.ready',
      questionIndex: 1,
      roundIndex: 0,
      roundTitle: 'Films',
    });
    expect(view).toMatchObject({
      phase: 'QUESTION_READY',
      questionIndex: 1,
      round: { index: 0, title: 'Films' },
      question: null,
      deadline: null,
      progress: null,
      myAnswer: null,
      reveal: null,
    });
  });

  it('drops the last answer when a resync lands on the next question being read out', () => {
    let view = server(initialGameView, {
      type: 'question.opened',
      question,
      deadline: 1,
      serverNow: 0,
    });
    view = gameReducer(view, {
      type: 'answerSent',
      questionIndex: 0,
      answer: { kind: 'choice', choiceIndex: 1 },
    });
    view = server(view, {
      type: 'game.state',
      state: gameState({ phase: 'QUESTION_READY', questionIndex: 1 }),
      serverNow: 0,
    });
    expect(view.myAnswer).toBeNull();
  });

  it('opens a question and clears the previous answer and reveal', () => {
    const before: GameView = {
      ...initialGameView,
      myAnswer: { questionIndex: 9, answer: { kind: 'choice', choiceIndex: 0 }, acked: true },
      reveal: { questionIndex: 9, correctAnswer: 'x' },
    };
    const view = server(
      before,
      { type: 'question.opened', question, deadline: 21_000, serverNow: 1_500 },
      1_000,
    );
    expect(view).toMatchObject({
      phase: 'QUESTION_OPEN',
      question,
      deadline: 21_000,
      clockOffsetMs: 500,
      myAnswer: null,
      reveal: null,
    });
  });

  it('tracks my answer: sent, then acknowledged', () => {
    let view = server(initialGameView, {
      type: 'question.opened',
      question,
      deadline: 21_000,
      serverNow: 1_000,
    });
    view = gameReducer(view, {
      type: 'answerSent',
      questionIndex: 0,
      answer: { kind: 'choice', choiceIndex: 1 },
    });
    expect(view.myAnswer?.acked).toBe(false);
    view = server(view, { type: 'answer.ack', questionIndex: 0 });
    expect(view.myAnswer?.acked).toBe(true);
  });

  it('ignores an ack for a different question', () => {
    const view = gameReducer(initialGameView, {
      type: 'answerSent',
      questionIndex: 2,
      answer: { kind: 'choice', choiceIndex: 1 },
    });
    expect(server(view, { type: 'answer.ack', questionIndex: 1 }).myAnswer?.acked).toBe(false);
  });

  it('un-locks a rejected answer so the player sees it did not count', () => {
    let view = gameReducer(initialGameView, {
      type: 'answerSent',
      questionIndex: 0,
      answer: { kind: 'choice', choiceIndex: 1 },
    });
    view = server(view, { type: 'error', code: 'TOO_LATE', message: "Time's up" });
    expect(view.myAnswer).toBeNull();
    expect(view.error?.code).toBe('TOO_LATE');
  });

  it('keeps my answer on an unrelated error', () => {
    let view = gameReducer(initialGameView, {
      type: 'answerSent',
      questionIndex: 0,
      answer: { kind: 'choice', choiceIndex: 1 },
    });
    view = server(view, { type: 'error', code: 'ALREADY_ANSWERED', message: 'already' });
    expect(view.myAnswer).not.toBeNull();
  });

  it('records progress, close, reveal, scoreboard and podium', () => {
    let view = server(initialGameView, { type: 'game.state', state: gameState(), serverNow: 0 });
    view = server(view, { type: 'answers.progress', answered: 1, total: 2 });
    expect(view.progress).toEqual({ answered: 1, total: 2 });
    view = server(view, { type: 'question.closed', questionIndex: 0 });
    expect(view.phase).toBe('QUESTION_CLOSED');
    view = server(view, {
      type: 'answer.revealed',
      questionIndex: 0,
      correctAnswer: 'Rudolph',
      you: { correct: true, points: 80 },
    });
    expect(view.reveal).toEqual({
      questionIndex: 0,
      correctAnswer: 'Rudolph',
      you: { correct: true, points: 80 },
    });
    const standings = [{ playerId: 'p1', name: 'Nan', score: 80, rank: 1 }];
    view = server(view, { type: 'scoreboard.updated', standings });
    expect(view.phase).toBe('SCOREBOARD');
    expect(view.players[0]?.score).toBe(80);
    view = server(view, { type: 'game.finished', podium: standings });
    expect(view).toMatchObject({ phase: 'FINISHED', podium: standings });
  });

  it('starts a round with a clean slate', () => {
    const before = server(initialGameView, {
      type: 'question.opened',
      question,
      deadline: 1,
      serverNow: 0,
    });
    const view = server(before, { type: 'round.started', roundIndex: 1, roundTitle: 'Music' });
    expect(view).toMatchObject({
      phase: 'ROUND_INTRO',
      round: { index: 1, title: 'Music' },
      question: null,
      deadline: null,
    });
  });

  it('keeps my answer across a resync of the same question, drops it for a new one', () => {
    let view = server(initialGameView, {
      type: 'question.opened',
      question,
      deadline: 1,
      serverNow: 0,
    });
    view = gameReducer(view, {
      type: 'answerSent',
      questionIndex: 0,
      answer: { kind: 'choice', choiceIndex: 1 },
    });
    const same = server(view, {
      type: 'game.state',
      state: gameState({ phase: 'QUESTION_OPEN', questionIndex: 0, question }),
      serverNow: 0,
    });
    expect(same.myAnswer).not.toBeNull();
    const other = server(view, {
      type: 'game.state',
      state: gameState({
        phase: 'QUESTION_OPEN',
        questionIndex: 1,
        question: { ...question, index: 1 },
      }),
      serverNow: 0,
    });
    expect(other.myAnswer).toBeNull();
  });

  it('tracks connection status and dismisses errors; pong changes nothing', () => {
    let view = gameReducer(initialGameView, { type: 'connection', status: 'reconnecting' });
    expect(view.connection).toBe('reconnecting');
    view = server(view, { type: 'error', code: 'INTERNAL', message: 'x' });
    view = gameReducer(view, { type: 'dismissError' });
    expect(view.error).toBeNull();
    expect(server(view, { type: 'pong' })).toBe(view);
  });
  it("restores a reveal and the player's result missed while the phone slept", () => {
    const view = server(initialGameView, {
      type: 'game.state',
      state: gameState({ phase: 'ANSWER_REVEALED', questionIndex: 0, question }),
      serverNow: 0,
      reveal: { questionIndex: 0, correctAnswer: 'Rudolph', you: { correct: true, points: 75 } },
      yourAnswer: { questionIndex: 0 },
    });
    expect(view.reveal).toEqual({
      questionIndex: 0,
      correctAnswer: 'Rudolph',
      you: { correct: true, points: 75 },
    });
    expect(view.myAnswer).toEqual({ questionIndex: 0, answer: null, acked: true });
  });

  it('marks an answer as locked in when a resync says it was recorded', () => {
    let view = server(initialGameView, {
      type: 'question.opened',
      question,
      deadline: 1,
      serverNow: 0,
    });
    view = gameReducer(view, {
      type: 'answerSent',
      questionIndex: 0,
      answer: { kind: 'choice', choiceIndex: 1 },
    });
    view = server(view, {
      type: 'game.state',
      state: gameState({ phase: 'QUESTION_OPEN', questionIndex: 0, question }),
      serverNow: 0,
      yourAnswer: { questionIndex: 0 },
    });
    // The ack itself was lost while disconnected; the resync settles it, keeping the payload.
    expect(view.myAnswer).toEqual({
      questionIndex: 0,
      answer: { kind: 'choice', choiceIndex: 1 },
      acked: true,
    });
  });
});
