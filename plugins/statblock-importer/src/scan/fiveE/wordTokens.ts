import { wordKey } from '../vocabulary';

/** A recognised word taken apart: what stands before its first letter or digit, from there to its last, and after. */
export interface TokenParts {
  readonly lead: string;
  readonly core: string;
  readonly trail: string;
}

/** Words so small and common that a hyphen between two of them is a speck, never a compound. */
const SMALL_WORDS: ReadonlySet<string> = new Set(['a', 'an', 'the', 'of', 'in', 'on', 'to', 'it', 'its', 'is', 'at', 'by', 'or', 'and', 'as', 'if', 'be', 'no', 'so', 'for', 'from', 'with']);
/** What the statblocks of a book are printed with; any other character in a word is a sign of a misreading. */
const ODD = /[^A-Za-z0-9.,;:'()\-+/%]/;
const LETTERS = /^[A-Za-z]+$/;
/** A word with an apostrophe where the language has one: a possessive or a contraction. */
const POSSESSIVE = /^[A-Za-z]+'(?:s|t|d|ll|re|ve|m)$|^[A-Za-z]+s'$/;

/** A word without the differences that are no misreading: the shapes of quotes and dashes. */
export function plainToken(text: string): string {
  return text.normalize('NFKC').replace(/[‘’`´]/g, "'").replace(/[“”]/g, '"').replace(/[−–—]/g, '-');
}

export function partsOf(token: string): TokenParts {
  const match = /^([^A-Za-z0-9]*)(.*?)([^A-Za-z0-9]*)$/.exec(token);
  return { lead: match?.[1] ?? '', core: match?.[2] ?? '', trail: match?.[3] ?? '' };
}

export function isOdd(token: string): boolean {
  return ODD.test(token);
}

export function isLetters(text: string): boolean {
  return LETTERS.test(text);
}

/** Letters, with a hyphen or an apostrophe between them at most: a word as it is printed. */
export function isCleanWord(core: string): boolean {
  return /^[A-Za-z]+(?:['-][A-Za-z]+)*'?$/.test(core);
}

export function isSmallWord(word: string): boolean {
  return SMALL_WORDS.has(word.toLowerCase());
}

/** Whether `with` is `without` and one apostrophe more, where a possessive or a contraction has it. */
export function addsApostrophe(without: string, withIt: string): boolean {
  return POSSESSIVE.test(withIt) && !without.includes("'") && withIt.replace("'", '') === without;
}

/** Whether two words have the same letters and digits, in any case and with any marks between them. */
export function sameLetters(a: string, b: string): boolean {
  return wordKey(a) === wordKey(b);
}

/** A printed number's digits where a reading may have letters that look like them ("l0" is 10). */
export function digitsLike(text: string): string {
  return text.replace(/[lI|]/g, '1').replace(/[Oo]/g, '0');
}
