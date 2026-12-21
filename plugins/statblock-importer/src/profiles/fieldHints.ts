import { PROFILE_LIMITS, wordsOf } from './profileLimits';

/**
 * The patterns of a profile's field hints, as text: a pattern's captures number the hints of the
 * fields it fills (`{0}`, `{1|…}`), and its literal text is what the book prints around the values.
 * Where a hint goes in a template is the text reader's (`../textReader/profile/resolveHints.ts`).
 */

/** A capture's number, at each capture of a pattern. */
export const NUMBERED = /(?<!\\)\{(\d+)(?=[}|])/g;

/** A pattern's text outside its captures, unescaped: what the book prints around the values. */
export function literalText(pattern: string): string {
  return pattern.replace(/(?<!\\)\{[^}]*\}/g, ' ').replace(/\\(.)/g, '$1');
}

/** A pattern whose literal text could be a label, never a phrase of the book. */
export function literalFits(pattern: string): boolean {
  const literal = literalText(pattern);
  const letters = literal.replace(/[^\p{L}]/gu, '').length;
  return pattern.length <= PROFILE_LIMITS.patternLength && letters <= PROFILE_LIMITS.patternLetters && wordsOf(literal).length <= PROFILE_LIMITS.labelWords;
}

/** The numbers a pattern's captures use: each must name one of its hints. */
export function captureNumbers(pattern: string): number[] {
  return [...pattern.matchAll(NUMBERED)].map((match) => Number(match[1]));
}
