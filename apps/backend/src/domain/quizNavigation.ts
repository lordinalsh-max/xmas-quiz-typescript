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

/** Everything the quizmaster needs to read the question out. Still leaves out the answer. */
export function toHostQuestion(entry: QuestionEntry): PublicQuestion {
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

/**
 * What a player's phone gets once answers open: enough to answer, but not the question itself.
 * The prompt and clip are removed here, on the server, so they can't be dug out of the phone's
 * network traffic either (ADR 0016).
 */
export function toPlayerQuestion(entry: QuestionEntry): PublicQuestion {
  const { index, roundIndex, roundTitle, question } = entry;
  const common = { index, roundIndex, roundTitle, timeLimitSeconds: question.timeLimitSeconds };
  switch (question.kind) {
    case 'multipleChoice':
      return { kind: 'multipleChoice', ...common, choices: question.choices, ...imageOf(question) };
    case 'freeText':
      return { kind: 'freeText', ...common, ...imageOf(question) };
    case 'song':
      return { kind: 'song', ...common };
  }
}

/** Spread-if-present: with exactOptionalPropertyTypes, `image: undefined` is not allowed. */
function imageOf(question: { readonly image?: { readonly key: string } | undefined }) {
  return question.image ? { image: { url: mediaUrl(question.image.key) } } : {};
}
