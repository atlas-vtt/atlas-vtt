/**
 * Finding a page of a book: its statblocks by name, a page by its number, and the pages' own text,
 * all matched without regard to case or accents. Pure.
 */

import type { PageNumbers } from './pageNumbers';

/** A statblock as Read finds and lists it: in the book's order, and only where it has a name. */
export interface StatblockName {
  readonly id: string;
  readonly page: number;
  readonly name: string;
}

export interface StatblockHit {
  readonly kind: 'statblock';
  readonly id: string;
  readonly name: string;
  readonly page: number;
}

export interface PageHit {
  readonly kind: 'page';
  readonly page: number;
}

/** A stretch of a page's text around a match, the match set apart. */
export interface Snippet {
  readonly before: string;
  readonly match: string;
  readonly after: string;
}

export interface TextHit {
  readonly kind: 'text';
  readonly page: number;
  /** Which match of the page it is, counted from 0. */
  readonly index: number;
  readonly snippet: Snippet;
}

export type SearchHit = StatblockHit | PageHit | TextHit;

/** Statblocks listed for one query at most. */
export const MAX_STATBLOCK_HITS = 20;
/** Characters of a page's text shown on each side of a match, about. */
const SNIPPET_REACH = 36;

const NOT_ASCII = /[^ -~]/;
const MARKS = /\p{M}/gu;
const SPACES_COLLAPSE = /\s{2,}|[^\S ]/g;
const WORD_CHAR = /[\p{L}\p{N}]/u;
const LETTER = /\p{L}/u;
const LOWER_LETTER = /\p{Ll}/u;
const FOLD_CHAR_CACHE = new Map<string, string>();
const FOLD_CHAR_CACHE_MAX = 2048;
const FOLDED_STATBLOCKS = new WeakMap<readonly StatblockName[], readonly string[]>();
const NEAR_WORD_MIN = 4;
const NEAR_WORD_MAX = 24;
/**
 * Characters a PDF's text layer can hold that no font prints: a font's private glyphs (a numeral drawn in its own
 * style comes out as U+E541), control characters, code points never assigned, and the replacement character.
 * Spaces beside them go with them, so one space stands in their place.
 */
const UNPRINTABLE = / *[\p{Co}\p{Cc}\p{Cn}\uFFFD]+ */gu;

/**
 * Where each character of a folded text came from in its text, kept as runs: from `from[k]` on, folded characters stand
 * for the text's characters from `to[k]` on, one for one, until the next run begins. A page of plain letters is one
 * run, however long, so the map of a whole book stays small.
 */
export interface FoldOrigin {
  readonly from: Int32Array;
  readonly to: Int32Array;
}

/** Text as it is compared: lower case, without accents, ligatures taken apart, white space single. */
export interface FoldedText {
  readonly text: string;
  readonly folded: string;
  /** Where the folded characters came from; `null` where each stands at its own place in `text`. */
  readonly origin: FoldOrigin | null;
}

/** One character as it is compared: lower case, without accents, smart apostrophes/hyphens normalised, ligatures taken apart. */
export function foldChar(char: string): string {
  if (char === '\u2018' || char === '\u2019') return "'";
  if (char === '\u2010' || char === '\u2011') return '-';
  const cached = FOLD_CHAR_CACHE.get(char);
  if (cached !== undefined) return cached;
  const folded = char.toLowerCase().normalize('NFKD').replace(MARKS, '');
  if (FOLD_CHAR_CACHE.size < FOLD_CHAR_CACHE_MAX) FOLD_CHAR_CACHE.set(char, folded);
  return folded;
}

/** The index in `text.text` of the folded character at `index`; the text's length past its end. */
export function originOf(text: FoldedText, index: number): number {
  if (index >= text.folded.length) return text.text.length;
  const { origin } = text;
  if (!origin || index <= 0) return Math.max(0, index);
  let low = 0;
  let high = origin.from.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if ((origin.from[middle] ?? 0) <= index) low = middle;
    else high = middle - 1;
  }
  return (origin.to[low] ?? 0) + index - (origin.from[low] ?? 0);
}

const isAsciiLetter = (code: number): boolean => (code >= 0x61 && code <= 0x7a) || (code >= 0x41 && code <= 0x5a);

function letterStep(text: string, pos: number): number {
  const code = text.charCodeAt(pos);
  if (code < 0x80) return isAsciiLetter(code) ? 1 : 0;
  const len = (text.codePointAt(pos) ?? 0) > 0xffff ? 2 : 1;
  return LETTER.test(text.slice(pos, pos + len)) ? len : 0;
}

function isLetterBefore(raw: string, pos: number): boolean {
  const code = raw.charCodeAt(pos);
  if (code < 0x80) return isAsciiLetter(code);
  const start = code >= 0xdc00 && code <= 0xdfff && pos > 0 && raw.charCodeAt(pos - 1) >= 0xd800 && raw.charCodeAt(pos - 1) <= 0xdbff ? pos - 1 : pos;
  return LETTER.test(raw.slice(start, pos + 1));
}

function isLowerAt(raw: string, pos: number): boolean {
  const code = raw.charCodeAt(pos);
  if (code < 0x80) return code >= 0x61 && code <= 0x7a;
  return LOWER_LETTER.test(raw.slice(pos, pos + ((raw.codePointAt(pos) ?? 0) > 0xffff ? 2 : 1)));
}

/** Positions of words broken at a line's end: a letter, a hyphen, a line break, and a lowercase letter that goes on. */
function findLineEndHyphens(raw: string): number[] {
  const joins: number[] = [];
  for (let nl = raw.indexOf('\n'); nl >= 0; nl = raw.indexOf('\n', nl + 1)) {
    if (nl < 2 || nl + 1 >= raw.length) continue;
    const ch = raw.charCodeAt(nl - 1);
    if ((ch === 0x2d || ch === 0x00ad || ch === 0x2010 || ch === 0x2011) && isLetterBefore(raw, nl - 2) && isLowerAt(raw, nl + 1)) joins.push(nl - 1);
  }
  return joins;
}

/**
 * `text` with its white space made single and trimmed, and folded for comparing. With `joinLineEnds`, a word a line's
 * end broke with a hyphen ("light-" and "ning" on the next line) is folded as the one word it is; `text` keeps the
 * hyphen and the break as they are printed.
 */
export function foldText(raw: string, joinLineEnds = false): FoldedText {
  const joins = joinLineEnds ? findLineEndHyphens(raw) : [];
  const text = raw.replace(SPACES_COLLAPSE, ' ').trim();
  // Nearly every page is plain ASCII (its white space is single spaces by now), whose lower case keeps every index.
  if (joins.length === 0 && !NOT_ASCII.test(text)) return { text, folded: text.toLowerCase(), origin: null };
  // A page's lines are trimmed and single-spaced already, so `raw` and `text` share every index; other text has no joins.
  const chunks: string[] = [];
  let foldedLen = 0;
  const from: number[] = [0];
  const to: number[] = [0];
  /** Appends folded characters that stand for `text` from `at` on, one for one, opening a run where they do not go on from the last. */
  const put = (part: string, at: number): void => {
    const last = from.length - 1;
    if (at !== (to[last] ?? 0) + foldedLen - (from[last] ?? 0)) {
      from.push(foldedLen);
      to.push(at);
    }
    chunks.push(part);
    foldedLen += part.length;
  };
  let join = 0;
  let nextJoin = joins[0] ?? -1;
  let asciiStart = 0;
  for (let index = 0; index < text.length;) {
    const code = text.charCodeAt(index);
    if (index !== nextJoin && code >= 0x20 && code <= 0x7e) {
      index++;
      continue;
    }
    if (index > asciiStart) put(text.slice(asciiStart, index).toLowerCase(), asciiStart);
    if (index === nextJoin) {
      // The hyphen and the break after it are no part of the word.
      nextJoin = joins[++join] ?? -1;
      index += 2;
    } else {
      const charLen = (text.codePointAt(index) ?? 0) > 0xffff ? 2 : 1;
      const part = foldChar(text.slice(index, index + charLen));
      // Every character a ligature or an accent unfolds into stands for the one it came from.
      if (part.length === 1) put(part, index);
      else for (const each of part) put(each, index);
      index += charLen;
    }
    asciiStart = index;
  }
  if (asciiStart < text.length) put(text.slice(asciiStart).toLowerCase(), asciiStart);
  return { text, folded: chunks.join(''), origin: from.length > 1 ? { from: Int32Array.from(from), to: Int32Array.from(to) } : null };
}

/** Adds every letter word of length 4..24 in `folded` to `words`, matching `searchNear.addWords` without per-word RegExp allocations. */
export function addBookWords(folded: string, words: Set<string>): void {
  const len = folded.length;
  for (let i = 0; i < len;) {
    let code = folded.charCodeAt(i);
    let step = code < 0x80 ? (isAsciiLetter(code) ? 1 : 0) : letterStep(folded, i);
    if (step === 0) { i += code < 0x80 ? 1 : (folded.codePointAt(i) ?? 0) > 0xffff ? 2 : 1; continue; }
    const start = i;
    i += step;
    while (i < len) {
      code = folded.charCodeAt(i);
      if (isAsciiLetter(code)) { i++; continue; }
      if (code < 0x80 || (step = letterStep(folded, i)) === 0) break;
      i += step;
    }
    const wordLen = i - start;
    if (wordLen >= NEAR_WORD_MIN && wordLen <= NEAR_WORD_MAX) words.add(folded.slice(start, i));
  }
}

/** The query as it is compared. */
export const foldQuery = (query: string): string => foldText(query).folded;

function isWordChar(text: string, index: number): boolean {
  if (index < 0 || index >= text.length) return false;
  const code = text.charCodeAt(index);
  if (code < 0x80) return isAsciiLetter(code) || (code >= 0x30 && code <= 0x39);
  return WORD_CHAR.test(text[index] ?? '');
}

/** How well a name holds the query: at its start, at the start of a word, anywhere; `null` for not at all. */
function nameRank(name: string, query: string): number | null {
  if (name.startsWith(query)) return 0;
  let at = name.indexOf(query);
  if (at < 0) return null;
  while (at >= 0) {
    if (!isWordChar(name, at - 1)) return 1;
    at = name.indexOf(query, at + 1);
  }
  return 2;
}

/** The statblocks whose name holds `query`: names that start with it first, then those with a word that does, in the book's order within each. */
export function statblockHits(statblocks: readonly StatblockName[], query: string): StatblockHit[] {
  const wanted = foldQuery(query);
  if (!wanted) return [];
  let folded = FOLDED_STATBLOCKS.get(statblocks);
  if (!folded || folded.length !== statblocks.length) {
    folded = statblocks.map((each) => foldQuery(each.name));
    FOLDED_STATBLOCKS.set(statblocks, folded);
  }
  const ranked: { readonly hit: StatblockHit; readonly rank: number; readonly order: number }[] = [];
  for (let order = 0; order < statblocks.length; order++) {
    const rank = nameRank(folded[order] ?? '', wanted);
    if (rank !== null) {
      const { id, name, page } = statblocks[order]!;
      ranked.push({ hit: { kind: 'statblock', id, name, page }, rank, order });
    }
  }
  return ranked.sort((a, b) => a.rank - b.rank || a.order - b.order).slice(0, MAX_STATBLOCK_HITS).map((each) => each.hit);
}

/** The page a query names by its number ("12", "p. 12", "page 12", or "#12" for the file's count), zero-based, as `numbers` reads it. */
export function pageHit(query: string, numbers: Pick<PageNumbers, 'pageOf'>): PageHit | null {
  const page = numbers.pageOf(query);
  return page === null ? null : { kind: 'page', page };
}

/** Text as a snippet prints it: what no font prints is a space. */
const readable = (text: string): string => text.replace(UNPRINTABLE, ' ');

/** The stretch of the page's text around the match at `at` (of `length` folded characters), cut at words, printable. */
export function snippetAt(text: FoldedText, at: number, length: number): Snippet {
  const start = originOf(text, at);
  const end = at + length >= text.folded.length ? text.text.length : originOf(text, at + length);
  let from = Math.max(0, start - SNIPPET_REACH);
  let to = Math.min(text.text.length, end + SNIPPET_REACH);
  if (from > 0) from = text.text.indexOf(' ', from) + 1 || from;
  if (from > start) from = start;
  if (to < text.text.length) to = Math.max(end, text.text.lastIndexOf(' ', to));
  return {
    before: `${from > 0 ? '…' : ''}${readable(text.text.slice(from, start))}`,
    match: readable(text.text.slice(start, end)),
    after: `${readable(text.text.slice(end, to))}${to < text.text.length ? '…' : ''}`,
  };
}

/** Every match of the folded `query` in a page's text, up to `limit`, as hits on `page`. */
export function textHits(text: FoldedText, query: string, page: number, limit: number): TextHit[] {
  const hits: TextHit[] = [];
  if (!query) return hits;
  let at = text.folded.indexOf(query);
  while (at >= 0 && hits.length < limit) {
    hits.push({ kind: 'text', page, index: hits.length, snippet: snippetAt(text, at, query.length) });
    at = text.folded.indexOf(query, at + query.length);
  }
  return hits;
}
