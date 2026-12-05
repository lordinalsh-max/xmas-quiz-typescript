import type { PublicGameState, PublicPlayer, QuizInput } from '@xmas-quiz/shared';
import type { Connection, GameMeta, PlayerItem } from '../data/items.ts';
import { questionAt, toPublicQuestion } from '../domain/quizNavigation.ts';

/** Builds the snapshot a client receives on connect/reconnect (`game.state`). */
export function toPublicGameState(
  meta: GameMeta,
  quiz: QuizInput,
  players: readonly PlayerItem[],
  connections: readonly Connection[],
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
    case 'QUESTION_OPEN':
    case 'QUESTION_CLOSED':
    case 'ANSWER_REVEALED':
    case 'SCOREBOARD': {
      const entry = questionAt(quiz, state.questionIndex);
      roundIndex = entry?.roundIndex ?? null;
      question = entry ? toPublicQuestion(entry) : null;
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
