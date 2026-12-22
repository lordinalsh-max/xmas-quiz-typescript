import type {
  AnswerPayload,
  ErrorCode,
  GamePhaseName,
  PublicPlayer,
  PublicQuestion,
  ServerMessage,
  Standing,
  YourResult,
} from '@xmas-quiz/shared';
import type { ConnectionStatus } from '../live/connection.ts';

/**
 * Everything a player or host screen shows, derived purely from server messages. The reducer
 * is `(state, action) => state` with no side effects, so it's tested without React or sockets.
 */
export interface GameView {
  readonly connection: ConnectionStatus;
  readonly synced: boolean; // false until the first game.state arrives
  readonly joinCode: string | null;
  readonly quizTitle: string | null;
  readonly phase: GamePhaseName;
  readonly round: { readonly index: number; readonly title: string } | null;
  readonly totalQuestions: number;
  /** Set as soon as a question is announced; players get `question` only when answers open. */
  readonly questionIndex: number | null;
  readonly question: PublicQuestion | null;
  readonly deadline: number | null;
  /** serverTime − localTime, so countdowns are right even if the phone's clock isn't. */
  readonly clockOffsetMs: number;
  readonly progress: { readonly answered: number; readonly total: number } | null;
  readonly myAnswer: {
    readonly questionIndex: number;
    /** null when we only know an answer was recorded (learned from a resync, not this tab). */
    readonly answer: AnswerPayload | null;
    readonly acked: boolean;
  } | null;
  readonly reveal: {
    readonly questionIndex: number;
    readonly correctAnswer: string;
    readonly you?: YourResult;
  } | null;
  readonly players: readonly PublicPlayer[];
  readonly standings: readonly Standing[];
  readonly podium: readonly Standing[] | null;
  readonly error: { readonly code: ErrorCode; readonly message: string } | null;
}

export type GameAction =
  | { readonly type: 'server'; readonly message: ServerMessage; readonly receivedAt: number }
  | { readonly type: 'connection'; readonly status: ConnectionStatus }
  | { readonly type: 'answerSent'; readonly questionIndex: number; readonly answer: AnswerPayload }
  | { readonly type: 'dismissError' };

export const initialGameView: GameView = {
  connection: 'connecting',
  synced: false,
  joinCode: null,
  quizTitle: null,
  phase: 'LOBBY',
  round: null,
  totalQuestions: 0,
  questionIndex: null,
  question: null,
  deadline: null,
  clockOffsetMs: 0,
  progress: null,
  myAnswer: null,
  reveal: null,
  players: [],
  standings: [],
  podium: null,
  error: null,
};

export function gameReducer(state: GameView, action: GameAction): GameView {
  switch (action.type) {
    case 'connection':
      return { ...state, connection: action.status };
    case 'answerSent':
      return {
        ...state,
        myAnswer: { questionIndex: action.questionIndex, answer: action.answer, acked: false },
        error: null,
      };
    case 'dismissError':
      return { ...state, error: null };
    case 'server':
      return applyServerMessage(state, action.message, action.receivedAt);
  }
}

function applyServerMessage(state: GameView, message: ServerMessage, receivedAt: number): GameView {
  switch (message.type) {
    case 'game.state': {
      const s = message.state;
      const sameQuestion = state.questionIndex === s.questionIndex;
      return {
        ...state,
        synced: true,
        joinCode: s.joinCode,
        quizTitle: s.quizTitle,
        phase: s.phase,
        round: s.roundIndex === null ? null : { index: s.roundIndex, title: s.roundTitle ?? '' },
        totalQuestions: s.totalQuestions,
        questionIndex: s.questionIndex,
        question: s.question,
        deadline: s.deadline,
        clockOffsetMs: message.serverNow - receivedAt,
        players: s.players,
        // The server is the source of truth for what this player has done; fall back to
        // what this tab already knew about the same question.
        myAnswer: message.yourAnswer
          ? sameQuestion && state.myAnswer?.questionIndex === message.yourAnswer.questionIndex
            ? { ...state.myAnswer, acked: true }
            : { questionIndex: message.yourAnswer.questionIndex, answer: null, acked: true }
          : sameQuestion
            ? state.myAnswer
            : null,
        reveal: message.reveal ?? (sameQuestion ? state.reveal : null),
      };
    }
    case 'lobby.playerJoined':
      return state.players.some((p) => p.playerId === message.player.playerId)
        ? state
        : { ...state, players: [...state.players, message.player] };
    case 'round.started':
      return {
        ...state,
        phase: 'ROUND_INTRO',
        round: { index: message.roundIndex, title: message.roundTitle },
        questionIndex: null,
        question: null,
        deadline: null,
        progress: null,
        myAnswer: null,
        reveal: null,
      };
    case 'question.ready':
      return {
        ...state,
        phase: 'QUESTION_READY',
        round: { index: message.roundIndex, title: message.roundTitle },
        questionIndex: message.questionIndex,
        question: message.question ?? null,
        deadline: null,
        progress: null,
        myAnswer: null,
        reveal: null,
        error: null,
      };
    case 'question.opened':
      return {
        ...state,
        phase: 'QUESTION_OPEN',
        round: { index: message.question.roundIndex, title: message.question.roundTitle },
        questionIndex: message.question.index,
        question: message.question,
        deadline: message.deadline,
        clockOffsetMs: message.serverNow - receivedAt,
        progress: null,
        myAnswer: null,
        reveal: null,
        error: null,
      };
    case 'answer.ack':
      return state.myAnswer?.questionIndex === message.questionIndex
        ? { ...state, myAnswer: { ...state.myAnswer, acked: true } }
        : state;
    case 'answers.progress':
      return { ...state, progress: { answered: message.answered, total: message.total } };
    case 'question.closed':
      return { ...state, phase: 'QUESTION_CLOSED' };
    case 'answer.revealed':
      return {
        ...state,
        phase: 'ANSWER_REVEALED',
        reveal: {
          questionIndex: message.questionIndex,
          correctAnswer: message.correctAnswer,
          ...(message.you ? { you: message.you } : {}),
        },
      };
    case 'scoreboard.updated':
      return {
        ...state,
        phase: 'SCOREBOARD',
        standings: message.standings,
        players: withScores(state.players, message.standings),
      };
    case 'game.finished':
      return {
        ...state,
        phase: 'FINISHED',
        podium: message.podium,
        questionIndex: null,
        question: null,
        deadline: null,
      };
    case 'pong':
      return state;
    case 'error':
      return {
        ...state,
        error: { code: message.code, message: message.message },
        // A rejected answer is not "locked in".
        myAnswer: isAnswerRejection(message.code) ? null : state.myAnswer,
      };
  }
}

function isAnswerRejection(code: ErrorCode): boolean {
  return (
    code === 'TOO_LATE' ||
    code === 'NOT_ACCEPTING_ANSWERS' ||
    code === 'WRONG_QUESTION' ||
    code === 'INVALID_ANSWER'
  );
}

function withScores(
  players: readonly PublicPlayer[],
  standings: readonly Standing[],
): PublicPlayer[] {
  const score = new Map(standings.map((s) => [s.playerId, s.score]));
  return players.map((p) => ({ ...p, score: score.get(p.playerId) ?? p.score }));
}
