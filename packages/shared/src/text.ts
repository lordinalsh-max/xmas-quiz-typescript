/**
 * Splits text into graphemes: what a person sees as one character. "👨‍👩‍👧" is one grapheme
 * but five code points; "é" may be one grapheme but two code points. Spreading a string
 * (`[...str]`) gives code points, which over-counts emoji and some scripts.
 */
const segmenter = new Intl.Segmenter('en', { granularity: 'grapheme' });

export function graphemes(text: string): string[] {
  return Array.from(segmenter.segment(text), (s) => s.segment);
}
