/**
 * Splits text into graphemes: what a person sees as one character. "👨‍👩‍👧" is one grapheme
 * but five code points; "é" may be one grapheme but two code points. Spreading a string
 * (`[...str]`) gives code points, which over-counts emoji and some scripts.
 */
const segmenter = new Intl.Segmenter('en', { granularity: 'grapheme' });

export function graphemes(text: string): string[] {
  return Array.from(segmenter.segment(text), (s) => s.segment);
}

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
        cell(previous, j) + 1, // deletion
        cell(current, j - 1) + 1, // insertion
        cell(previous, j - 1) + substitutionCost, // substitution
      );
    }
    previous = current;
  }
  return cell(previous, t.length);
}

/**
 * Reads a cell the loops above have already filled. `noUncheckedIndexedAccess` types every
 * `arr[i]` as possibly undefined; the index here is always in bounds, so `Number(...)` just
 * satisfies the compiler without an unreachable `?? fallback` branch (or a lint-banned `!`).
 */
const cell = (row: readonly number[], index: number): number => Number(row[index]);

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
