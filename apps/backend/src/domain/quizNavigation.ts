import { mediaUrl, type PublicQuestion, type Question, type QuizInput } from '@xmas-quiz/shared';

export interface QuestionEntry {
  readonly index: number;
  readonly roundIndex: number;
  readonly roundTitle: string;
  readonly question: Question;
}

/** Finds a question by its global index (0..total-1 across all rounds). */
export function questionAt(quiz: Pick<QuizInput, 'rounds'>, index: number): QuestionEntry | null {
  if (!Number.isInteger(index) || index < 0) return null;
  let remaining = index;
  for (const [roundIndex, round] of quiz.rounds.entries()) {
    const question = round.questions[remaining];
    if (question) return { index, roundIndex, roundTitle: round.title, question };
    remaining -= round.questions.length;
  }
  return null;
}

/** Strips the answer: this is the only form of a question ever sent to players. */
export function toPublicQuestion(entry: QuestionEntry): PublicQuestion {
  const { index, roundIndex, roundTitle, question } = entry;
  const common = {
    index,
    roundIndex,
    roundTitle,
    prompt: question.prompt,
    timeLimitSeconds: question.timeLimitSeconds,
  };
  switch (question.kind) {
    case 'multipleChoice':
      return { kind: 'multipleChoice', ...common, choices: question.choices, ...imageOf(question) };
    case 'freeText':
      return { kind: 'freeText', ...common, ...imageOf(question) };
    case 'song':
      return { kind: 'song', ...common, audio: { url: mediaUrl(question.audio.key) } };
  }
}

/** Spread-if-present: with exactOptionalPropertyTypes, `image: undefined` is not allowed. */
function imageOf(question: { readonly image?: { readonly key: string } | undefined }) {
  return question.image ? { image: { url: mediaUrl(question.image.key) } } : {};
}
