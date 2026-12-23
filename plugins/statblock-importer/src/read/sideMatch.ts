import { foldChar } from './bookSearch';
import { isWordCharAt } from './searchQuery';

/**
 * Where the side panel's search finds its words in a text, pure: a word typed is found where a word of the text starts
 * with it, never inside one, folded as the book search folds. A one-letter word before the last is found only as a word
 * of its own: typed and followed by another, it was meant whole ("i really like"), while the last word is still being
 * typed and may be the start of a longer one. Words found in the order typed, next to each other, make one run.
 */

/** A piece of a text, from `start` to `end`. */
export interface TextRange {
  readonly start: number;
  readonly end: number;
}

/** A text folded, and where in it each folded character came from; `null` where each stands at its own place. */
interface Folded {
  readonly folded: string;
  readonly from: readonly number[] | null;
}

/** Where a word typed (by its place in the query) is found in a folded text. */
interface Hit extends TextRange {
  readonly word: number;
}

const ASCII = /^[\0-\x7f]*$/u;
const FOLDING_CACHE = new Map<string, Folded>();
const FOLDING_CACHE_MAX = 512;
const FOLDING_CACHE_MAX_LEN = 4096;
let lastMatchesText = '';
let lastMatchesWords: readonly string[] = [];
let lastMatchesResult: TextMatches | null = null;

function sameWords(a: readonly string[], b: readonly string[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** `text` as the search compares it, keeping where each folded character came from when indices shift. */
function folding(text: string): Folded {
  if (ASCII.test(text)) return { folded: text.toLowerCase(), from: null };
  const cached = FOLDING_CACHE.get(text);
  if (cached) return cached;
  const chunks: string[] = [];
  let foldedLen = 0;
  let from: number[] | null = null;
  let asciiStart = 0;
  const len = text.length;
  const flushAscii = (end: number): void => {
    if (end <= asciiStart) return;
    chunks.push(text.slice(asciiStart, end).toLowerCase());
    if (from) for (let i = asciiStart; i < end; i++) from.push(i);
    foldedLen += end - asciiStart;
  };
  for (let at = 0; at < len;) {
    const code = text.charCodeAt(at);
    if (code < 0x80) {
      at++;
      continue;
    }
    flushAscii(at);
    const charLen = (text.codePointAt(at) ?? 0) > 0xffff ? 2 : 1;
    const plain = foldChar(text.slice(at, at + charLen));
    if (!from && plain.length !== charLen) {
      from = new Array<number>(foldedLen);
      for (let i = 0; i < foldedLen; i++) from[i] = i;
    }
    if (from) for (let each = 0; each < plain.length; each++) from.push(at);
    chunks.push(plain);
    foldedLen += plain.length;
    at += charLen;
    asciiStart = at;
  }
  flushAscii(len);
  const result: Folded = { folded: chunks.join(''), from };
  if (len <= FOLDING_CACHE_MAX_LEN) {
    if (FOLDING_CACHE.size >= FOLDING_CACHE_MAX) FOLDING_CACHE.clear();
    FOLDING_CACHE.set(text, result);
  }
  return result;
}

/** `text` without case, accents or ligatures: what a search compares. */
export function fold(text: string): string {
  if (ASCII.test(text)) return text.toLowerCase();
  const chunks: string[] = [];
  let asciiStart = 0;
  const len = text.length;
  for (let at = 0; at < len;) {
    if (text.charCodeAt(at) < 0x80) {
      at++;
      continue;
    }
    if (at > asciiStart) chunks.push(text.slice(asciiStart, at).toLowerCase());
    const charLen = (text.codePointAt(at) ?? 0) > 0xffff ? 2 : 1;
    chunks.push(foldChar(text.slice(at, at + charLen)));
    at += charLen;
    asciiStart = at;
  }
  if (asciiStart < len) chunks.push(text.slice(asciiStart).toLowerCase());
  return chunks.join('');
}

/** Whether the word typed at `index` of `words` is found only as a word of its own. */
function wholeOnly(words: readonly string[], index: number): boolean {
  return index < words.length - 1 && (words[index] ?? '').length === 1;
}

/** Whether `word` found at `at` in `folded` counts: at the start of a word, and a word of its own where `whole`. */
function countsAt(folded: string, wordLen: number, wordStart: boolean, at: number, whole: boolean): boolean {
  if (!wordStart) return true;
  if (isWordCharAt(folded, at - 1)) return false;
  return !whole || !isWordCharAt(folded, at + wordLen);
}

/** Whether the folded text holds `word` where it counts. */
function holds(folded: string, word: string, whole: boolean, wordStart: boolean): boolean {
  const wordLen = word.length;
  for (let at = folded.indexOf(word); at >= 0; at = folded.indexOf(word, at + 1)) {
    if (countsAt(folded, wordLen, wordStart, at, whole)) return true;
  }
  return false;
}

/** Whether every word is found, where it counts, in one of the folded texts. */
export function matchesAll(folded: readonly string[], words: readonly string[]): boolean {
  for (let i = 0; i < words.length; i++) {
    const word = words[i]!;
    const whole = wholeOnly(words, i);
    const wordStart = isWordCharAt(word, 0);
    let matched = false;
    for (let j = 0; j < folded.length; j++) {
      if (holds(folded[j]!, word, whole, wordStart)) {
        matched = true;
        break;
      }
    }
    if (!matched) return false;
  }
  return true;
}

/** Every place a word typed is found in the folded text, in the text's order. */
function hitsIn(folded: string, words: readonly string[]): Hit[] {
  const hits: Hit[] = [];
  for (let index = 0; index < words.length; index++) {
    const word = words[index]!;
    const whole = wholeOnly(words, index);
    const wordStart = isWordCharAt(word, 0);
    const wordLen = word.length;
    for (let at = folded.indexOf(word); at >= 0; at = folded.indexOf(word, at + 1)) {
      if (countsAt(folded, wordLen, wordStart, at, whole)) hits.push({ start: at, end: at + wordLen, word: index });
    }
  }
  return words.length > 1 ? hits.sort((a, b) => a.start - b.start || a.word - b.word) : hits;
}

/** For each hit, the hit of the next word typed that stands right after the word it is in, with no word between; or none. */
function nextInRow(folded: string, hits: readonly Hit[]): (number | null)[] {
  return hits.map((hit, index) => {
    let after = hit.end;
    while (isWordCharAt(folded, after)) after++;
    let gap = after;
    while (gap < folded.length && !isWordCharAt(folded, gap)) gap++;
    for (let next = index + 1; next < hits.length; next++) {
      const other = hits[next];
      if (!other || other.start > gap) break;
      if (other.start >= after && other.word === hit.word + 1) return next;
    }
    return null;
  });
}

/** The runs of all the words typed in their order, next to each other: each from its first word to its last. */
function fullRuns(hits: readonly Hit[], next: readonly (number | null)[], count: number): TextRange[] {
  const runs: TextRange[] = [];
  hits.forEach((hit, index) => {
    if (hit.word !== 0) return;
    let last: number | null = index;
    for (let word = 1; word < count && last !== null; word++) last = next[last] ?? null;
    const end = last === null ? undefined : hits[last];
    if (end) runs.push({ start: hit.start, end: end.end });
  });
  return runs;
}

/** The fewest hits in a row of the text that hold every word found in it, from the first to the last. */
function densest(hits: readonly Hit[]): TextRange | null {
  const found = new Set(hits.map((hit) => hit.word)).size;
  const seen = new Map<number, number>();
  let best: TextRange | null = null;
  let left = 0;
  for (const hit of hits) {
    seen.set(hit.word, (seen.get(hit.word) ?? 0) + 1);
    while (seen.size === found) {
      const first = hits[left];
      if (!first) break;
      if (!best || hit.end - first.start < best.end - best.start) best = { start: first.start, end: Math.max(hit.end, first.end) };
      const remaining = (seen.get(first.word) ?? 1) - 1;
      if (remaining === 0) seen.delete(first.word);
      else seen.set(first.word, remaining);
      left++;
    }
  }
  return best;
}

/** Where in `text` a folded piece lies. */
function inText(text: string, { from }: Folded, { start, end }: TextRange): TextRange {
  if (!from) return { start, end };
  const at = from[start] ?? text.length;
  // A match ending mid-ligature (e.g. "f" in "ﬁ", or "def" in "deﬁne") spans the whole ligature character.
  const last = end > start ? (from[end - 1] ?? at) : at;
  let stop = end;
  while (stop < from.length && (from[stop] ?? text.length) <= last) stop++;
  return { start: at, end: stop < from.length ? (from[stop] ?? text.length) : text.length };
}

/** What a search's `words` find in `text`, set apart where it is shown, and the best of it. */
export interface TextMatches {
  /** The pieces set apart: the runs of all the words typed where there are any, else each word found, words in a row as one. */
  readonly marked: readonly TextRange[];
  /** The first run of all the words typed, else the shortest piece that holds every word found; `null` where none is found. */
  readonly best: TextRange | null;
}

/** What `words` find in `text`. */
export function textMatches(text: string, words: readonly string[]): TextMatches {
  if (words.length === 0 || text.length === 0) return { marked: [], best: null };
  if (lastMatchesResult && lastMatchesText === text && sameWords(lastMatchesWords, words)) return lastMatchesResult;
  const folded = folding(text);
  const hits = hitsIn(folded.folded, words);
  let result: TextMatches;
  if (hits.length === 0) {
    result = { marked: [], best: null };
  } else if (words.length === 1) {
    const first = hits[0]!;
    result = !folded.from
      ? { marked: hits.map(({ start, end }) => ({ start, end })), best: { start: first.start, end: first.end } }
      : { marked: hits.map((range) => inText(text, folded, range)), best: inText(text, folded, first) };
  } else {
    const next = nextInRow(folded.folded, hits);
    const runs = fullRuns(hits, next, words.length);
    const marked: TextRange[] = runs.length > 0 ? runs : hits.map((hit, index) => {
      const after = next[index];
      const joined = after === null || after === undefined ? undefined : hits[after];
      return joined ? { start: hit.start, end: joined.end } : { start: hit.start, end: hit.end };
    });
    const best = runs[0] ?? densest(hits);
    result = !folded.from ? { marked, best } : { marked: marked.map((range) => inText(text, folded, range)), best: best && inText(text, folded, best) };
  }
  lastMatchesText = text;
  lastMatchesWords = words;
  lastMatchesResult = result;
  return result;
}
