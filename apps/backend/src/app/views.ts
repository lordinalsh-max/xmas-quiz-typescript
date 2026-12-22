import type { PublicGameState, PublicPlayer, QuizInput } from '@xmas-quiz/shared';
import type { Connection, GameMeta, PlayerItem } from '../data/items.ts';
import { currentQuestionIndex } from '../domain/gameState.ts';
import { questionAt, toHostQuestion, toPlayerQuestion } from '../domain/quizNavigation.ts';

/** Builds the snapshot a client receives on connect/reconnect (`game.state`), as their role may see it. */
export function toPublicGameState(
  meta: GameMeta,
  quiz: QuizInput,
  players: readonly PlayerItem[],
  connections: readonly Connection[],
  role: Connection['role'],
): PublicGameState {
  const online = new Set(connections.flatMap((c) => (c.role === 'player' ? [c.playerId] : [])));
  const state = meta.state;

  let roundIndex: number | null = null;
  let question: PublicGameState['question'] = null;
  let deadline: number | null = null;

  switch (state.phase) {
    case 'ROUND_INTRO':
      roundIndex = state.roundIndex;
      break;
    case 'QUESTION_READY': {
      // Players only learn the question number until the quizmaster opens answers.
      const entry = questionAt(quiz, state.questionIndex);
      roundIndex = entry?.roundIndex ?? null;
      question = entry && role === 'host' ? toHostQuestion(entry) : null;
      break;
    }
    case 'QUESTION_OPEN':
    case 'QUESTION_CLOSED':
    case 'ANSWER_REVEALED':
    case 'SCOREBOARD': {
      const entry = questionAt(quiz, state.questionIndex);
      roundIndex = entry?.roundIndex ?? null;
      question = entry ? (role === 'host' ? toHostQuestion(entry) : toPlayerQuestion(entry)) : null;
      deadline =
        state.phase === 'QUESTION_OPEN' || state.phase === 'QUESTION_CLOSED'
          ? state.deadline
          : null;
      break;
    }
    case 'LOBBY':
    case 'FINISHED':
      break;
  }

  return {
    gameId: meta.gameId,
    joinCode: meta.joinCode,
    quizTitle: meta.quizTitle,
    phase: state.phase,
    roundIndex,
    roundTitle: roundIndex === null ? null : (quiz.rounds[roundIndex]?.title ?? null),
    totalQuestions: quiz.rounds.reduce((n, r) => n + r.questions.length, 0),
    questionIndex: currentQuestionIndex(state),
    question,
    deadline,
    players: players.map((p): PublicPlayer => ({
      playerId: p.playerId,
      name: p.name,
      score: p.score,
      connected: online.has(p.playerId),
    })),
  };
}
