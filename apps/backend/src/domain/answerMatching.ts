import { graphemes, type AnswerPayload, type Question, type SongParts } from '@xmas-quiz/shared';

/** Fuzzy matching only applies to accepted answers longer than this (in characters). */
const FUZZY_MIN_LENGTH = 5;
const LEADING_ARTICLE = /^(the|a|an) /;
const DIGITS_ONLY = /^[\p{N} ]+$/u;

/**
 * Normalises a free-text answer so that trivial differences don't cost points:
 *   "  The Muppet's Christmas Carol! " → "muppets christmas carol"
 *   "Noël"  → "noel"   (accents removed via Unicode decomposition)
 *   "Tom & Jerry" → "tom and jerry"
 */
export function normaliseFreeText(input: string): string {
  return input
    .normalize('NFKD')
    .replace(/\p{M}/gu, '') // drop combining marks (accents) left by NFKD
    .toLocaleLowerCase('en-GB')
    .replace(/['’`]/g, '') // apostrophes vanish: "rudolph's" → "rudolphs"
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ') // any other punctuation/whitespace run → one space
    .trim()
    .replace(LEADING_ARTICLE, '');
}

/**
 * Levenshtein edit distance (insertions, deletions, substitutions), computed over graphemes
 * so emoji and accented letters count as one character. Classic two-row dynamic programme.
 *
 * The `?? Infinity` fallbacks are unreachable (indexes stay in bounds) but required by
 * `noUncheckedIndexedAccess`, which types every `arr[i]` as possibly undefined. They are the
 * only uncovered branches in the domain, which is why the branch threshold is 95%, not 100%.
 */
export function editDistance(a: string, b: string): number {
  const s = graphemes(a);
  const t = graphemes(b);
  let previous = Array.from({ length: t.length + 1 }, (_, j) => j);
  for (let i = 1; i <= s.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= t.length; j += 1) {
      const substitutionCost = s[i - 1] === t[j - 1] ? 0 : 1;
      current[j] = Math.min(
        (previous[j] ?? Infinity) + 1, // deletion
        (current[j - 1] ?? Infinity) + 1, // insertion
        (previous[j - 1] ?? Infinity) + substitutionCost, // substitution
      );
    }
    previous = current;
  }
  return previous[t.length] ?? Infinity;
}

/**
 * True when `given` matches any accepted answer after normalisation, allowing one typo for
 * longer, non-numeric answers ("Rudolp" for "Rudolph"). Numbers must match exactly, otherwise
 * 1964 would accept 1965. Spelling variants two edits apart ("Rudolf") need their own
 * accepted answer: allowing two edits would make "Dancer" match "Prancer".
 */
export function matchesFreeText(given: string, acceptedAnswers: readonly string[]): boolean {
  const answer = normaliseFreeText(given);
  if (answer === '') return false;

  return acceptedAnswers.some((accepted) => {
    const target = normaliseFreeText(accepted);
    if (answer === target) return true;
    const fuzzyAllowed = graphemes(target).length >= FUZZY_MIN_LENGTH && !DIGITS_ONLY.test(target);
    return fuzzyAllowed && editDistance(answer, target) <= 1;
  });
}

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
