import type { OutlineEntry } from '../source/pdfTypes';
import { foldQuery } from './bookSearch';
import type { ContentsHit, TitleMatchRank } from './searchModel';

/**
 * Pure query parsing, title matching/ranking, and PDF outline search.
 * Handles single words, multi-word queries, and quoted exact phrases ("fire giant"),
 * all folded identically to indexed book text.
 */

export const MIN_SEARCH_CHARS = 2;

export interface QueryTerm {
  /** Folded non-empty term text. */
  readonly text: string;
  /** True when enclosed in quotes (`"exact phrase"`). */
  readonly phrase: boolean;
}

export interface ParsedQuery {
  readonly raw: string;
  /** Folded full query with quotes stripped, used for contiguous title ranking. */
  readonly folded: string;
  /** Distinct non-empty query terms in typed order. */
  readonly terms: readonly QueryTerm[];
  /** Count of non-space folded characters across all terms. */
  readonly charCount: number;
  /** For each term, the book's words one letter off it that are looked for too (`searchNear.ts`); absent where none is. */
  readonly alike?: readonly (readonly string[])[];
}

export interface TitleRankScore {
  readonly rank: TitleMatchRank;
  /** Secondary tiebreaker within `rank`: exact match before word-boundary match before prefix. */
  readonly subRank: number;
  /** The title holds a word one letter off a typed one, in place of that one. */
  readonly near?: boolean;
}

const WORD_CHAR = /[\p{L}\p{N}]/u;
const LETTERS = /^\p{L}+$/u;
const TOKEN_RE = /["\u201c]([^"\u201d]*)["\u201d]?|(\S+)/g;
const NEAR_MIN_CHARS = 5;
const NEAR_LIMIT = 6;
const VOCAB_BUCKETS = new WeakMap<ReadonlySet<string>, { readonly size: number; readonly byFirst: Map<string, readonly string[]> }>();

/** Whether the character at `index` in `text` is a letter or digit. */
export function isWordCharAt(text: string, index: number): boolean {
  if (index < 0 || index >= text.length) return false;
  const code = text.charCodeAt(index);
  if (code < 0x80) return (code >= 0x61 && code <= 0x7a) || (code >= 0x30 && code <= 0x39) || (code >= 0x41 && code <= 0x5a);
  return WORD_CHAR.test(text[index] ?? '');
}

/** Whether the match `[at, at + length)` in `text` sits on whole-word boundaries on both sides. */
export function isWholeWordMatch(text: string, at: number, length: number): boolean {
  return !isWordCharAt(text, at - 1) && !isWordCharAt(text, at + length);
}

/** Parses `raw` into folded terms, keeping quoted spans intact as exact phrases and splitting unquoted words. */
export function parseSearchQuery(raw: string): ParsedQuery {
  const terms: QueryTerm[] = [];
  const seen = new Set<string>();
  const allParts: string[] = [];

  for (const match of raw.matchAll(TOKEN_RE)) {
    const quoted = match[1];
    const word = match[2];
    const phrase = quoted !== undefined;
    const folded = foldQuery(phrase ? quoted : (word ?? ''));
    if (!folded) continue;
    allParts.push(folded);
    const key = `${phrase ? 'p' : 'w'}:${folded}`;
    if (!seen.has(key)) {
      seen.add(key);
      terms.push({ text: folded, phrase });
    }
  }

  const folded = allParts.join(' ');
  const charCount = folded.replace(/\s+/g, '').length;
  return { raw, folded, terms, charCount };
}

/** Best boundary match of `needle` inside `haystack`: 0 = whole word at word start, 1 = word start prefix, 2 = inside a word; `-1` if absent. */
function contiguousKind(haystack: string, needle: string): -1 | 0 | 1 | 2 {
  let at = haystack.indexOf(needle);
  if (at < 0) return -1;
  let best: 0 | 1 | 2 = 2;
  while (at >= 0) {
    if (!isWordCharAt(haystack, at - 1)) {
      if (!isWordCharAt(haystack, at + needle.length)) return 0;
      best = 1;
    }
    at = haystack.indexOf(needle, at + 1);
  }
  return best;
}

/**
 * Ranks how closely `foldedTitle` matches `query`; returns `null` if any term is missing.
 * Starts-with (0) beats word-start (1) beats substring (2) beats multi-word word-starts (3) beats multi-word contains (4).
 */
export function rankTitleMatch(foldedTitle: string, query: ParsedQuery): TitleRankScore | null {
  if (!foldedTitle || query.terms.length === 0) return null;
  for (const term of query.terms) {
    if (!foldedTitle.includes(term.text)) return null;
  }

  const full = query.terms.length === 1 ? (query.terms[0]?.text ?? '') : query.folded;
  if (full && foldedTitle.startsWith(full)) {
    const exact = foldedTitle.length === full.length;
    const subRank = exact ? 0 : !isWordCharAt(foldedTitle, full.length) ? 1 : 2;
    return { rank: 0, subRank };
  }

  if (full) {
    const kind = contiguousKind(foldedTitle, full);
    if (kind === 0) return { rank: 1, subRank: 0 };
    if (kind === 1) return { rank: 1, subRank: 1 };
    if (kind === 2) return { rank: 2, subRank: 0 };
  }

  let allWordStart = true;
  let allWholeWord = true;
  for (const term of query.terms) {
    const kind = contiguousKind(foldedTitle, term.text);
    if (kind === 2 || kind === -1) {
      allWordStart = false;
      allWholeWord = false;
      break;
    }
    if (kind !== 0) allWholeWord = false;
  }
  return allWordStart ? { rank: 3, subRank: allWholeWord ? 0 : 1 } : { rank: 4, subRank: 0 };
}

/** Whether `haystack` holds `needle` as a word of its own. */
export function holdsWord(haystack: string, needle: string): boolean {
  for (let at = haystack.indexOf(needle); at >= 0; at = haystack.indexOf(needle, at + 1)) {
    if (isWholeWordMatch(haystack, at, needle.length)) return true;
  }
  return false;
}

/**
 * Ranks `foldedTitle` as `rankTitleMatch` does and, where a typed word is missing from it, as the title that holds a
 * word one letter off it in its place (`query.alike`), marked `near`; `null` if a term is missing either way.
 */
export function rankTitle(foldedTitle: string, query: ParsedQuery): TitleRankScore | null {
  const exact = rankTitleMatch(foldedTitle, query);
  if (exact || !query.alike) return exact;
  const terms: QueryTerm[] = [];
  for (const [index, term] of query.terms.entries()) {
    if (foldedTitle.includes(term.text)) terms.push(term);
    else {
      const found = query.alike[index]?.find((word) => holdsWord(foldedTitle, word));
      if (found === undefined) return null;
      terms.push({ text: found, phrase: false });
    }
  }
  const score = rankTitleMatch(foldedTitle, { ...query, terms, folded: terms.map((term) => term.text).join(' ') });
  return score && { ...score, near: true };
}

/** Flattened PDF outline entry pre-folded for fast matching. */
export interface FlatContentsEntry {
  readonly title: string;
  readonly folded: string;
  readonly page: number;
  readonly depth: number;
  readonly top: number | null;
  readonly order: number;
}

/** Flattens a book's outline tree into entries that target a real page, preserving outline order and nesting depth. */
export function flattenContents(entries: readonly OutlineEntry[]): FlatContentsEntry[] {
  const flat: FlatContentsEntry[] = [];
  const walk = (list: readonly OutlineEntry[], depth: number): void => {
    for (const entry of list) {
      if (entry.page !== null && entry.title.trim()) {
        const title = entry.title.trim();
        const folded = foldQuery(title);
        if (folded) {
          flat.push({ title, folded, page: entry.page, depth, top: entry.top, order: flat.length });
        }
      }
      if (entry.children.length > 0) walk(entry.children, depth + 1);
    }
  };
  walk(entries, 0);
  return flat;
}

/** Matches `query` against flattened contents entries, ranked starts-with > word-start > contains, then outline order; titles that hold only a word one letter off come last. */
export function searchContents(entries: readonly FlatContentsEntry[], query: ParsedQuery): ContentsHit[] {
  if (query.charCount < MIN_SEARCH_CHARS || entries.length === 0) return [];
  const ranked: { readonly hit: ContentsHit; readonly near: boolean; readonly rank: TitleMatchRank; readonly subRank: number; readonly order: number }[] = [];
  for (const entry of entries) {
    const score = rankTitle(entry.folded, query);
    if (!score) continue;
    ranked.push({
      near: score.near === true,
      rank: score.rank,
      subRank: score.subRank,
      order: entry.order,
      hit: {
        kind: 'contents',
        title: entry.title,
        page: entry.page,
        depth: entry.depth,
        top: entry.top,
        rank: score.rank,
        ...(score.near ? { near: true } : {}),
        place: { page: entry.page, top: entry.top, rects: [], line: null, statblockId: null },
      },
    });
  }
  ranked.sort((a, b) => Number(a.near) - Number(b.near) || a.rank - b.rank || a.subRank - b.subRank || a.order - b.order);
  return ranked.map((each) => each.hit);
}

function oneOffFast(a: string, b: string): boolean {
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  const sLen = short.length;
  const lLen = long.length;
  if (lLen - sLen > 1) return false;
  let at = 0;
  while (at < sLen && short.charCodeAt(at) === long.charCodeAt(at)) at++;
  if (sLen === lLen) {
    if (at === sLen) return false;
    let tail = at + 1;
    while (tail < sLen && short.charCodeAt(tail) === long.charCodeAt(tail)) tail++;
    if (tail === sLen) return true;
    if (at + 1 >= sLen || short.charCodeAt(at) !== long.charCodeAt(at + 1) || short.charCodeAt(at + 1) !== long.charCodeAt(at)) return false;
    for (let k = at + 2; k < sLen; k++) if (short.charCodeAt(k) !== long.charCodeAt(k)) return false;
    return true;
  }
  for (let k = at; k < sLen; k++) if (short.charCodeAt(k) !== long.charCodeAt(k + 1)) return false;
  return true;
}

function vocabBuckets(words: ReadonlySet<string>): Map<string, readonly string[]> {
  const cached = VOCAB_BUCKETS.get(words);
  if (cached && cached.size === words.size) return cached.byFirst;
  const grouped = new Map<string, string[]>();
  for (const word of words) {
    const first = word[0];
    if (first === undefined) continue;
    const bucket = grouped.get(first);
    if (bucket) bucket.push(word);
    else grouped.set(first, [word]);
  }
  for (const bucket of grouped.values()) bucket.sort();
  VOCAB_BUCKETS.set(words, { size: words.size, byFirst: grouped });
  return grouped;
}

function bucketBegins(bucket: readonly string[], start: string): boolean {
  let lo = 0;
  let hi = bucket.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((bucket[mid] ?? '') < start) lo = mid + 1;
    else hi = mid;
  }
  const candidate = bucket[lo];
  return candidate !== undefined && candidate.startsWith(start);
}

/**
 * Indexed equivalent of `searchNear.withAlike`: uses lazy first-letter sorted buckets per vocabulary set so prefix
 * checks run in O(log K) and near-word scans touch only one first-letter bucket with zero substring allocations.
 */
export function resolveAlike(query: ParsedQuery, words: ReadonlySet<string>): ParsedQuery {
  if (words.size === 0 || query.terms.length === 0) return query;
  let buckets: Map<string, readonly string[]> | null = null;
  let any = false;
  const alike = query.terms.map((term) => {
    const { text, phrase } = term;
    if (phrase || text.length < NEAR_MIN_CHARS || words.has(text) || !LETTERS.test(text)) return [];
    buckets ??= vocabBuckets(words);
    const bucket = buckets.get(text[0] ?? '');
    if (!bucket || bucketBegins(bucket, text)) return [];
    const near: string[] = [];
    for (let i = 0; i < bucket.length; i++) {
      const each = bucket[i]!;
      if (Math.abs(each.length - text.length) <= 1 && oneOffFast(each, text)) {
        near.push(each);
        if (near.length === NEAR_LIMIT) break;
      }
    }
    if (near.length > 0) any = true;
    return near;
  });
  return any ? { ...query, alike } : query;
}
