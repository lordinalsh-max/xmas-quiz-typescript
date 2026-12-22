import { describe, expect, it } from 'vitest';
import { HOST_COMMANDS, LEGAL_HOST_COMMANDS, type HostCommand } from '@xmas-quiz/shared';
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
      'showQuestion', // → Q0 being read out
      'openQuestion', // → Q0 open
      'closeQuestion', // → Q0 closed
      'revealAnswer', // → revealed
      'showScoreboard', // → scoreboard
      'next', // → Q1 being read out (same round, no intro)
      'openQuestion', // → Q1 open
      'revealAnswer', // → revealed (straight from open)
      'next', // → ROUND_INTRO r1 (skipping the scoreboard)
      'showQuestion', // → Q2 being read out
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
      'QUESTION_READY',
      'QUESTION_OPEN',
      'QUESTION_CLOSED',
      'ANSWER_REVEALED',
      'SCOREBOARD',
      'QUESTION_READY',
      'QUESTION_OPEN',
      'ANSWER_REVEALED',
      'ROUND_INTRO',
      'QUESTION_READY',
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
    const ready = play(['startGame', 'showQuestion']);
    expect(ready).toEqual({ phase: 'QUESTION_READY', questionIndex: 0 }); // no clock yet
    const result = transition(ready, 'openQuestion', ctx(50_000));
    expect(result).toEqual({
      ok: true,
      value: { phase: 'QUESTION_OPEN', questionIndex: 0, openedAt: 50_000, deadline: 70_000 },
    });
  });

  it('next within a round reads out the following question, then opens it with its own limit', () => {
    const scoreboard = play([
      'startGame',
      'showQuestion',
      'openQuestion',
      'revealAnswer',
      'showScoreboard',
    ]);
    const ready = transition(scoreboard, 'next', ctx(80_000));
    expect(ready).toEqual({ ok: true, value: { phase: 'QUESTION_READY', questionIndex: 1 } });
    if (!ready.ok) throw new Error();
    const result = transition(ready.value, 'openQuestion', ctx(90_000));
    expect(result).toEqual({
      ok: true,
      value: { phase: 'QUESTION_OPEN', questionIndex: 1, openedAt: 90_000, deadline: 100_000 },
    });
  });

  it('closeQuestion keeps the timing so late answers can be judged', () => {
    const open = play(['startGame', 'showQuestion', 'openQuestion']);
    const closed = play(['closeQuestion'], open);
    expect(closed).toMatchObject({ phase: 'QUESTION_CLOSED', questionIndex: 0 });
    if (open.phase !== 'QUESTION_OPEN' || closed.phase !== 'QUESTION_CLOSED') throw new Error();
    expect(closed.deadline).toBe(open.deadline);
  });

  it('endGame finishes from any unfinished phase', () => {
    const states = [
      initialState,
      play(['startGame']),
      play(['startGame', 'showQuestion']),
      play(['startGame', 'showQuestion', 'openQuestion']),
      play(['startGame', 'showQuestion', 'openQuestion', 'closeQuestion']),
      play(['startGame', 'showQuestion', 'openQuestion', 'revealAnswer']),
      play(['startGame', 'showQuestion', 'openQuestion', 'revealAnswer', 'showScoreboard']),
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
    expect(transition(corrupt, 'showQuestion', ctx())).toEqual({
      ok: true,
      value: { phase: 'FINISHED' },
    });
  });

  it('finishes rather than crashing if a stored question index is past the end of the quiz', () => {
    const corrupt: GameState = { phase: 'QUESTION_READY', questionIndex: 99 };
    expect(transition(corrupt, 'openQuestion', ctx())).toEqual({
      ok: true,
      value: { phase: 'FINISHED' },
    });
  });

  it('does not mutate the input state', () => {
    const open = play(['startGame', 'showQuestion', 'openQuestion']);
    const snapshot = structuredClone(open);
    transition(open, 'closeQuestion', ctx());
    expect(open).toEqual(snapshot);
  });
});

describe('transition: illegal moves', () => {
  // The shared legality table the host screen uses. These tests prove it matches the real
  // state machine exactly: anything not listed for a phase must be rejected.
  const legal: Readonly<Record<GameState['phase'], readonly HostCommand[]>> = LEGAL_HOST_COMMANDS;
  const sample: Record<GameState['phase'], GameState> = {
    LOBBY: initialState,
    ROUND_INTRO: play(['startGame']),
    QUESTION_READY: play(['startGame', 'showQuestion']),
    QUESTION_OPEN: play(['startGame', 'showQuestion', 'openQuestion']),
    QUESTION_CLOSED: play(['startGame', 'showQuestion', 'openQuestion', 'closeQuestion']),
    ANSWER_REVEALED: play(['startGame', 'showQuestion', 'openQuestion', 'revealAnswer']),
    SCOREBOARD: play([
      'startGame',
      'showQuestion',
      'openQuestion',
      'revealAnswer',
      'showScoreboard',
    ]),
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
    expect(currentQuestionIndex(play(['startGame', 'showQuestion']))).toBe(0);
    expect(currentQuestionIndex(play(['startGame', 'showQuestion', 'openQuestion']))).toBe(0);
    expect(
      currentQuestionIndex(play(['startGame', 'showQuestion', 'openQuestion', 'closeQuestion'])),
    ).toBe(0);
    expect(
      currentQuestionIndex(play(['startGame', 'showQuestion', 'openQuestion', 'revealAnswer'])),
    ).toBe(0);
    expect(
      currentQuestionIndex(
        play(['startGame', 'showQuestion', 'openQuestion', 'revealAnswer', 'showScoreboard']),
      ),
    ).toBe(0);
    expect(currentQuestionIndex(play(['endGame']))).toBeNull();
  });
});
