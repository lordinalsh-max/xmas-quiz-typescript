import {
  matchesFreeText,
  type AnswerPayload,
  type Question,
  type SongParts,
} from '@xmas-quiz/shared';

// normaliseFreeText, editDistance and matchesFreeText live in packages/shared/src/text.ts so
// the quiz editor can suggest library matches with exactly the rules used for marking.

export interface Marking {
  /** Share of the question's points earned: 0, 0.5 (half a song) or 1. */
  readonly fraction: number;
  /** Song questions only: which halves were right. */
  readonly parts?: SongParts;
}

/** Marks an answer. A payload of the wrong kind for the question is simply incorrect. */
export function markAnswer(question: Question, answer: AnswerPayload): Marking {
  switch (question.kind) {
    case 'multipleChoice':
      return whole(answer.kind === 'choice' && answer.choiceIndex === question.correctIndex);
    case 'freeText':
      return whole(
        answer.kind === 'text' && matchesFreeText(answer.text, question.acceptedAnswers),
      );
    case 'song': {
      // Each half is matched on its own, with the same forgiveness as free text.
      const parts: SongParts =
        answer.kind === 'song'
          ? {
              title: matchesFreeText(answer.title, question.acceptedTitles),
              artist: matchesFreeText(answer.artist, question.acceptedArtists),
            }
          : { title: false, artist: false };
      return { fraction: (Number(parts.title) + Number(parts.artist)) / 2, parts };
    }
  }
}

const whole = (correct: boolean): Marking => ({ fraction: correct ? 1 : 0 });

/** True only for a fully correct answer. */
export function isAnswerCorrect(question: Question, answer: AnswerPayload): boolean {
  return markAnswer(question, answer).fraction === 1;
}

/** The text shown to everyone when the answer is revealed. */
export function correctAnswerText(question: Question): string {
  switch (question.kind) {
    case 'multipleChoice':
      return question.choices[question.correctIndex] ?? '';
    case 'freeText':
      return question.acceptedAnswers[0] ?? '';
    case 'song':
      return `${question.acceptedTitles[0] ?? ''} by ${question.acceptedArtists[0] ?? ''}`;
  }
}
