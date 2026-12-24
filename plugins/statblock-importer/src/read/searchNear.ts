import type { ParsedQuery } from './searchQuery';

/**
 * Words one letter off: what a search also looks for where the typed word leads nowhere by itself. The rule: the typed
 * word has five letters or more and no word of the book begins with it; a word of the book is near it when it begins
 * with the same letter and differs by one letter wrong, one missing, one too many, or two neighbours swapped. Found by
 * going through the book's words once per typed word, which is a book's few thousand, not its text.
 */

/** The shortest typed word that is looked for one letter off: in shorter ones, one letter is most of the word. */
export const NEAR_MIN_CHARS = 5;
/** The words of a book kept for it: long enough to be near a typed word, short enough to be one. */
const WORD_MIN = NEAR_MIN_CHARS - 1;
const WORD_MAX = 24;
/** Near words looked for per typed word, at most. */
const NEAR_LIMIT = 6;

const WORD = /\p{L}+/gu;
const LETTERS = /^\p{L}+$/u;

/** Adds the words of a page's folded text to a book's `words`. */
export function addWords(folded: string, words: Set<string>): void {
  for (const match of folded.matchAll(WORD)) {
    const word = match[0];
    if (word.length >= WORD_MIN && word.length <= WORD_MAX) words.add(word);
  }
}

/** Whether `a` and `b`, which differ, are one letter off each other: one wrong, one missing or too many, or two neighbours swapped. */
export function oneOff(a: string, b: string): boolean {
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  if (long.length - short.length > 1) return false;
  let at = 0;
  while (at < short.length && short[at] === long[at]) at++;
  if (short.length === long.length) {
    if (at === short.length) return false;
    if (short.slice(at + 1) === long.slice(at + 1)) return true;
    return short[at] === long[at + 1] && short[at + 1] === long[at] && short.slice(at + 2) === long.slice(at + 2);
  }
  return short.slice(at) === long.slice(at + 1);
}

/** The words of the book that are one letter off `word` and begin as it does, in the alphabet's order. */
export function nearWords(words: ReadonlySet<string>, word: string): string[] {
  const near: string[] = [];
  const first = word[0];
  for (const each of words) {
    if (each[0] === first && Math.abs(each.length - word.length) <= 1 && oneOff(each, word)) near.push(each);
  }
  return near.sort().slice(0, NEAR_LIMIT);
}

/** Whether a word of the book begins with `start`. */
function begins(words: ReadonlySet<string>, start: string): boolean {
  if (words.has(start)) return true;
  for (const each of words) if (each.length > start.length && each.startsWith(start)) return true;
  return false;
}

/**
 * `query` with, for each of its words that no word of the book begins with, the book's words one letter off it
 * (`alike`). The query itself where it has none: a quoted phrase is taken as typed, and so is a word the book has or
 * has a longer word of.
 */
export function withAlike(query: ParsedQuery, words: ReadonlySet<string>): ParsedQuery {
  let any = false;
  const alike = query.terms.map((term) => {
    if (term.phrase || term.text.length < NEAR_MIN_CHARS || !LETTERS.test(term.text) || begins(words, term.text)) return [];
    const near = nearWords(words, term.text);
    if (near.length > 0) any = true;
    return near;
  });
  return any ? { ...query, alike } : query;
}
