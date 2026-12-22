import type { GamePhaseName, HostCommand, QuizInput } from '@xmas-quiz/shared';
import { err, ok, type Result } from './result.ts';
import { deadlineFor } from './timing.ts';

/**
 * The game is a finite state machine. Each phase is one member of a discriminated union and
 * carries only the data that makes sense in that phase.
 *
 *   LOBBY ─startGame→ ROUND_INTRO ─showQuestion→ QUESTION_READY ─openQuestion→ QUESTION_OPEN
 *   QUESTION_OPEN ─closeQuestion→ QUESTION_CLOSED ─revealAnswer→ ANSWER_REVEALED
 *   QUESTION_OPEN ─revealAnswer→ ANSWER_REVEALED ─showScoreboard→ SCOREBOARD
 *   SCOREBOARD ─next→ QUESTION_READY (same round) | ROUND_INTRO (new round) | FINISHED (no more)
 *
 *   In QUESTION_READY the quizmaster reads the question aloud. The clock only starts when they
 *   open answers, so reading time never costs anyone points (ADR 0016).
 *   `next` also works from ANSWER_REVEALED (skip the scoreboard); `endGame` works from anywhere.
 */
export type GameState =
  | { readonly phase: 'LOBBY' }
  | {
      readonly phase: 'ROUND_INTRO';
      readonly roundIndex: number;
      readonly nextQuestionIndex: number;
    }
  | { readonly phase: 'QUESTION_READY'; readonly questionIndex: number }
  | {
      readonly phase: 'QUESTION_OPEN' | 'QUESTION_CLOSED';
      readonly questionIndex: number;
      readonly openedAt: number;
      readonly deadline: number;
    }
  | {
      readonly phase: 'ANSWER_REVEALED' | 'SCOREBOARD';
      readonly questionIndex: number;
      readonly openedAt: number;
    }
  | { readonly phase: 'FINISHED' };

// Compile-time check that our phases and the wire protocol's phase names never drift apart.
// `Equals` is a type-level function: it evaluates to `true` only if A and B are the same set.
// `Assert<T extends true>` only accepts `true`, so if someone adds a phase on one side only,
// this line stops compiling. It is a type alias: it emits no JavaScript at all.
type Equals<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
type Assert<T extends true> = T;
export type PhasesMatchProtocol = Assert<Equals<GameState['phase'], GamePhaseName>>;

/** One entry per question, in play order: everything the state machine needs to know. */
export interface LayoutEntry {
  readonly roundIndex: number;
  readonly timeLimitSeconds: number;
}
export type QuizLayout = readonly LayoutEntry[];

/** Flattens rounds → a single ordered list. Question indexes are global (0..total-1). */
export function layoutOf(quiz: Pick<QuizInput, 'rounds'>): QuizLayout {
  return quiz.rounds.flatMap((round, roundIndex) =>
    round.questions.map((q) => ({ roundIndex, timeLimitSeconds: q.timeLimitSeconds })),
  );
}

export interface TransitionContext {
  readonly now: number;
  readonly layout: QuizLayout;
}

export interface TransitionError {
  readonly code: 'ILLEGAL_TRANSITION';
  readonly from: GameState['phase'];
  readonly command: HostCommand;
}

export const initialState: GameState = { phase: 'LOBBY' };

/**
 * Pure transition function: (state, command, context) → new state or an error.
 * No I/O, no clock reads, no mutation — the caller persists the result with an optimistic
 * concurrency check (Phase 3), so two host tabs can't both advance the game.
 */
export function transition(
  state: GameState,
  command: HostCommand,
  ctx: TransitionContext,
): Result<GameState, TransitionError> {
  const illegal = err<TransitionError>({ code: 'ILLEGAL_TRANSITION', from: state.phase, command });

  // `switch-exhaustiveness-check` (ESLint) fails the build if a HostCommand is ever added
  // without a case here.
  switch (command) {
    case 'startGame':
      return state.phase === 'LOBBY' ? ok(enterQuestion(0, ctx, { intro: true })) : illegal;

    case 'showQuestion':
      return state.phase === 'ROUND_INTRO'
        ? ok(readyQuestion(state.nextQuestionIndex, ctx))
        : illegal;

    case 'openQuestion':
      return state.phase === 'QUESTION_READY'
        ? ok(openQuestion(state.questionIndex, ctx))
        : illegal;

    case 'closeQuestion':
      return state.phase === 'QUESTION_OPEN' ? ok({ ...state, phase: 'QUESTION_CLOSED' }) : illegal;

    case 'revealAnswer':
      return state.phase === 'QUESTION_OPEN' || state.phase === 'QUESTION_CLOSED'
        ? ok({
            phase: 'ANSWER_REVEALED',
            questionIndex: state.questionIndex,
            openedAt: state.openedAt,
          })
        : illegal;

    case 'showScoreboard':
      return state.phase === 'ANSWER_REVEALED' ? ok({ ...state, phase: 'SCOREBOARD' }) : illegal;

    case 'next':
      return state.phase === 'ANSWER_REVEALED' || state.phase === 'SCOREBOARD'
        ? ok(
            enterQuestion(state.questionIndex + 1, ctx, {
              previousRound: roundOf(state.questionIndex, ctx),
            }),
          )
        : illegal;

    case 'endGame':
      return state.phase === 'FINISHED' ? illegal : ok({ phase: 'FINISHED' });
  }
}

function roundOf(questionIndex: number, ctx: TransitionContext): number | undefined {
  return ctx.layout[questionIndex]?.roundIndex;
}

/**
 * Moves to question `index`: via a round intro if it starts a new round, straight to reading
 * it out otherwise, or to FINISHED if there are no questions left.
 */
function enterQuestion(
  index: number,
  ctx: TransitionContext,
  options: { readonly intro?: boolean; readonly previousRound?: number | undefined },
): GameState {
  const entry = ctx.layout[index];
  if (!entry) return { phase: 'FINISHED' };
  const startsNewRound = options.intro === true || entry.roundIndex !== options.previousRound;
  return startsNewRound
    ? { phase: 'ROUND_INTRO', roundIndex: entry.roundIndex, nextQuestionIndex: index }
    : readyQuestion(index, ctx);
}

function readyQuestion(index: number, ctx: TransitionContext): GameState {
  return ctx.layout[index]
    ? { phase: 'QUESTION_READY', questionIndex: index }
    : { phase: 'FINISHED' };
}

function openQuestion(index: number, ctx: TransitionContext): GameState {
  const entry = ctx.layout[index];
  if (!entry) return { phase: 'FINISHED' };
  return {
    phase: 'QUESTION_OPEN',
    questionIndex: index,
    openedAt: ctx.now,
    deadline: deadlineFor(ctx.now, entry.timeLimitSeconds),
  };
}

/** The question the game is currently on, if any. */
export function currentQuestionIndex(state: GameState): number | null {
  switch (state.phase) {
    case 'QUESTION_READY':
    case 'QUESTION_OPEN':
    case 'QUESTION_CLOSED':
    case 'ANSWER_REVEALED':
    case 'SCOREBOARD':
      return state.questionIndex;
    case 'ROUND_INTRO':
    case 'LOBBY':
    case 'FINISHED':
      return null;
  }
}

/** Which host commands are legal right now — drives which buttons the host screen shows. */
export function allowedCommands(state: GameState, ctx: TransitionContext): HostCommand[] {
  const all: readonly HostCommand[] = [
    'startGame',
    'showQuestion',
    'openQuestion',
    'closeQuestion',
    'revealAnswer',
    'showScoreboard',
    'next',
    'endGame',
  ];
  return all.filter((command) => transition(state, command, ctx).ok);
}
