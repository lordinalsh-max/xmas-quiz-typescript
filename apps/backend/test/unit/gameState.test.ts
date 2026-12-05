import { describe, expect, it } from 'vitest';
import { HOST_COMMANDS, type HostCommand } from '@xmas-quiz/shared';
import {
  allowedCommands,
  currentQuestionIndex,
  initialState,
  layoutOf,
  transition,
  type GameState,
  type QuizLayout,
  type TransitionContext,
} from '../../src/domain/gameState.ts';

// Two rounds: round 0 has questions 0–1, round 1 has question 2.
const layout: QuizLayout = [
  { roundIndex: 0, timeLimitSeconds: 20 },
  { roundIndex: 0, timeLimitSeconds: 10 },
  { roundIndex: 1, timeLimitSeconds: 30 },
];
const ctx = (now = 1_000): TransitionContext => ({ now, layout });

/** Applies commands in order, failing the test loudly on any illegal step. */
function play(commands: readonly HostCommand[], start: GameState = initialState): GameState {
  return commands.reduce((state, command, step) => {
    const result = transition(state, command, ctx(1_000 * (step + 1)));
    if (!result.ok) throw new Error(`step ${step}: ${command} illegal from ${state.phase}`);
    return result.value;
  }, start);
}

describe('layoutOf', () => {
  it('flattens rounds into a global question order', () => {
    const quiz = {
      rounds: [
        { title: 'Films', questions: [{ timeLimitSeconds: 20 }, { timeLimitSeconds: 10 }] },
        { title: 'Music', questions: [{ timeLimitSeconds: 30 }] },
      ],
    } as unknown as Parameters<typeof layoutOf>[0]; // only the fields layoutOf reads
    expect(layoutOf(quiz)).toEqual(layout);
  });
});

describe('transition: the happy path through a whole game', () => {
  it('walks every phase in order', () => {
    const phases: string[] = [];
    let state = initialState;
    const steps: HostCommand[] = [
      'startGame', // → ROUND_INTRO r0
      'openQuestion', // → Q0 open
      'closeQuestion', // → Q0 closed
      'revealAnswer', // → revealed
      'showScoreboard', // → scoreboard
      'next', // → Q1 open (same round, no intro)
      'revealAnswer', // → revealed (straight from open)
      'next', // → ROUND_INTRO r1 (skipping the scoreboard)
      'openQuestion', // → Q2 open
      'revealAnswer',
      'showScoreboard',
      'next', // → FINISHED
    ];
    for (const command of steps) {
      state = play([command], state);
      phases.push(state.phase);
    }
    expect(phases).toEqual([
      'ROUND_INTRO',
      'QUESTION_OPEN',
      'QUESTION_CLOSED',
      'ANSWER_REVEALED',
      'SCOREBOARD',
      'QUESTION_OPEN',
      'ANSWER_REVEALED',
      'ROUND_INTRO',
      'QUESTION_OPEN',
      'ANSWER_REVEALED',
      'SCOREBOARD',
      'FINISHED',
    ]);
  });
});

describe('transition: details', () => {
  it('startGame enters round 0 at question 0', () => {
    expect(play(['startGame'])).toEqual({
      phase: 'ROUND_INTRO',
      roundIndex: 0,
      nextQuestionIndex: 0,
    });
  });

  it('openQuestion stamps openedAt with ctx.now and computes the deadline', () => {
    const intro = play(['startGame']);
    const result = transition(intro, 'openQuestion', ctx(50_000));
    expect(result).toEqual({
      ok: true,
      value: { phase: 'QUESTION_OPEN', questionIndex: 0, openedAt: 50_000, deadline: 70_000 },
    });
  });

  it('next within a round opens the following question immediately with its own time limit', () => {
    const scoreboard = play(['startGame', 'openQuestion', 'revealAnswer', 'showScoreboard']);
    const result = transition(scoreboard, 'next', ctx(90_000));
    expect(result).toEqual({
      ok: true,
      value: { phase: 'QUESTION_OPEN', questionIndex: 1, openedAt: 90_000, deadline: 100_000 },
    });
  });

  it('closeQuestion keeps the timing so late answers can be judged', () => {
    const open = play(['startGame', 'openQuestion']);
    const closed = play(['closeQuestion'], open);
    expect(closed).toMatchObject({ phase: 'QUESTION_CLOSED', questionIndex: 0 });
    if (open.phase !== 'QUESTION_OPEN' || closed.phase !== 'QUESTION_CLOSED') throw new Error();
    expect(closed.deadline).toBe(open.deadline);
  });

  it('endGame finishes from any unfinished phase', () => {
    const states = [
      initialState,
      play(['startGame']),
      play(['startGame', 'openQuestion']),
      play(['startGame', 'openQuestion', 'closeQuestion']),
      play(['startGame', 'openQuestion', 'revealAnswer']),
      play(['startGame', 'openQuestion', 'revealAnswer', 'showScoreboard']),
    ];
    for (const state of states) {
      expect(transition(state, 'endGame', ctx())).toEqual({
        ok: true,
        value: { phase: 'FINISHED' },
      });
    }
  });

  it('an empty quiz finishes immediately on start (defensive: the schema forbids it)', () => {
    const result = transition(initialState, 'startGame', { now: 0, layout: [] });
    expect(result).toEqual({ ok: true, value: { phase: 'FINISHED' } });
  });

  it('finishes rather than crashing if a stored round intro points past the end of the quiz', () => {
    // e.g. the persisted state outlived an edit to the quiz snapshot
    const corrupt: GameState = { phase: 'ROUND_INTRO', roundIndex: 5, nextQuestionIndex: 99 };
    expect(transition(corrupt, 'openQuestion', ctx())).toEqual({
      ok: true,
      value: { phase: 'FINISHED' },
    });
  });

  it('does not mutate the input state', () => {
    const open = play(['startGame', 'openQuestion']);
    const snapshot = structuredClone(open);
    transition(open, 'closeQuestion', ctx());
    expect(open).toEqual(snapshot);
  });
});

describe('transition: illegal moves', () => {
  // The full legality table. Anything not listed for a phase must be rejected.
  const legal: Record<GameState['phase'], readonly HostCommand[]> = {
    LOBBY: ['startGame', 'endGame'],
    ROUND_INTRO: ['openQuestion', 'endGame'],
    QUESTION_OPEN: ['closeQuestion', 'revealAnswer', 'endGame'],
    QUESTION_CLOSED: ['revealAnswer', 'endGame'],
    ANSWER_REVEALED: ['showScoreboard', 'next', 'endGame'],
    SCOREBOARD: ['next', 'endGame'],
    FINISHED: [],
  };
  const sample: Record<GameState['phase'], GameState> = {
    LOBBY: initialState,
    ROUND_INTRO: play(['startGame']),
    QUESTION_OPEN: play(['startGame', 'openQuestion']),
    QUESTION_CLOSED: play(['startGame', 'openQuestion', 'closeQuestion']),
    ANSWER_REVEALED: play(['startGame', 'openQuestion', 'revealAnswer']),
    SCOREBOARD: play(['startGame', 'openQuestion', 'revealAnswer', 'showScoreboard']),
    FINISHED: play(['endGame']),
  };

  const cases = Object.entries(sample).flatMap(([phase, state]) =>
    HOST_COMMANDS.map((command) => ({ phase, state, command })),
  );

  it.each(cases)('$phase + $command', ({ phase, state, command }) => {
    const result = transition(state, command, ctx());
    const shouldBeLegal = legal[phase as GameState['phase']].includes(command);
    expect(result.ok).toBe(shouldBeLegal);
    if (!result.ok) {
      expect(result.error).toEqual({ code: 'ILLEGAL_TRANSITION', from: phase, command });
    }
  });

  it('allowedCommands matches the legality table', () => {
    for (const [phase, state] of Object.entries(sample)) {
      expect(allowedCommands(state, ctx())).toEqual(legal[phase as GameState['phase']]);
    }
  });
});

describe('currentQuestionIndex', () => {
  it('is null outside question phases and the index inside them', () => {
    expect(currentQuestionIndex(initialState)).toBeNull();
    expect(currentQuestionIndex(play(['startGame']))).toBeNull();
    expect(currentQuestionIndex(play(['startGame', 'openQuestion']))).toBe(0);
    expect(currentQuestionIndex(play(['startGame', 'openQuestion', 'closeQuestion']))).toBe(0);
    expect(currentQuestionIndex(play(['startGame', 'openQuestion', 'revealAnswer']))).toBe(0);
    expect(
      currentQuestionIndex(play(['startGame', 'openQuestion', 'revealAnswer', 'showScoreboard'])),
    ).toBe(0);
    expect(currentQuestionIndex(play(['endGame']))).toBeNull();
  });
});
