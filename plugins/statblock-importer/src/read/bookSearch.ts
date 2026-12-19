/**
 * Finding a page of a book: its statblocks by name, a page by its number, and the pages' own text,
 * all matched without regard to case or accents. Pure.
 */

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
const SPACES = /\s+/g;
const WORD_CHAR = /[\p{L}\p{N}]/u;
/**
 * Characters a PDF's text layer can hold that no font prints: a font's private glyphs (a numeral drawn in its own
 * style comes out as U+E541), control characters, code points never assigned, and the replacement character.
 * Spaces beside them go with them, so one space stands in their place.
 */
const UNPRINTABLE = / *[\p{Co}\p{Cc}\p{Cn}\uFFFD]+ */gu;

/** Text as it is compared: lower case, without accents, ligatures taken apart, white space single. */
export interface FoldedText {
  readonly text: string;
  readonly folded: string;
  /** For each character of `folded`, the index in `text` it came from; `null` where they are the same. */
  readonly origin: readonly number[] | null;
}

/** One character as it is compared: lower case, without accents, smart apostrophes/hyphens normalised, ligatures taken apart. */
export function foldChar(char: string): string {
  if (char === '\u2018' || char === '\u2019') return "'";
  if (char === '\u2010' || char === '\u2011') return '-';
  return char.toLowerCase().normalize('NFKD').replace(MARKS, '');
}

/** `text` with its white space made single and trimmed, and folded for comparing. */
export function foldText(raw: string): FoldedText {
  const text = raw.replace(SPACES, ' ').trim();
  // Nearly every page is plain ASCII (its white space is single spaces by now), whose lower case keeps every index.
  if (!NOT_ASCII.test(text)) return { text, folded: text.toLowerCase(), origin: null };
  let folded = '';
  let origin: number[] | null = null;
  let asciiStart = 0;
  let index = 0;
  const len = text.length;
  while (index < len) {
    const code = text.charCodeAt(index);
    if (code >= 0x20 && code <= 0x7e) {
      index++;
      continue;
    }
    if (index > asciiStart) {
      const slice = text.slice(asciiStart, index).toLowerCase();
      if (origin !== null) {
        for (let at = asciiStart; at < index; at++) origin.push(at);
      }
      folded += slice;
    }
    const cp = text.codePointAt(index) ?? 0;
    const charLen = cp > 0xffff ? 2 : 1;
    const part = foldChar(text.slice(index, index + charLen));
    // Allocate `origin` lazily only when a code point shifts UTF-16 length (ligatures, combining marks, surrogates).
    if (origin === null && (charLen !== 1 || part.length !== 1)) {
      origin = [];
      for (let at = 0; at < folded.length; at++) origin.push(at);
    }
    folded += part;
    if (origin !== null) {
      for (let at = 0; at < part.length; at++) origin.push(index);
    }
    index += charLen;
    asciiStart = index;
  }
  if (asciiStart < len) {
    const slice = text.slice(asciiStart, len).toLowerCase();
    if (origin !== null) {
      for (let at = asciiStart; at < len; at++) origin.push(at);
    }
    folded += slice;
  }
  return { text, folded, origin };
}

/** The query as it is compared. */
export function foldQuery(query: string): string {
  return foldText(query).folded;
}

/** How well a name holds the query: at its start, at the start of a word, anywhere; `null` for not at all. */
function nameRank(name: string, query: string): number | null {
  if (name.startsWith(query)) return 0;
  let at = name.indexOf(query);
  if (at < 0) return null;
  while (at >= 0) {
    if (!WORD_CHAR.test(name[at - 1] ?? '')) return 1;
    at = name.indexOf(query, at + 1);
  }
  return 2;
}

/** The statblocks whose name holds `query`: names that start with it first, then those with a word that does, in the book's order within each. */
export function statblockHits(statblocks: readonly StatblockName[], query: string): StatblockHit[] {
  const wanted = foldQuery(query);
  if (!wanted) return [];
  const ranked: { readonly hit: StatblockHit; readonly rank: number; readonly order: number }[] = [];
  statblocks.forEach(({ id, name, page }, order) => {
    const rank = nameRank(foldQuery(name), wanted);
    if (rank !== null) ranked.push({ hit: { kind: 'statblock', id, name, page }, rank, order });
  });
  return ranked.sort((a, b) => a.rank - b.rank || a.order - b.order).slice(0, MAX_STATBLOCK_HITS).map((each) => each.hit);
}

/** The page a query names by its number ("12", "p. 12", "page 12"), zero-based, where the book has it. */
export function pageHit(query: string, pageCount: number): PageHit | null {
  const number = /^(?:p\.?|page)?\s*(\d{1,6})$/i.exec(query.trim())?.[1];
  if (number === undefined) return null;
  const page = Number(number);
  return page >= 1 && page <= pageCount ? { kind: 'page', page: page - 1 } : null;
}

function originOf(text: FoldedText, index: number): number {
  return text.origin ? (text.origin[index] ?? text.text.length) : index;
}

/** Text as a snippet prints it: what no font prints is a space. */
function readable(text: string): string {
  return text.replace(UNPRINTABLE, ' ');
}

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
