import type { SnippetPart } from './searchModel';

/**
 * A line of a book's text as a list of results shows it: what PDF extraction leaves in it tidied away, and never the
 * match itself, which stays exactly as it stands on the page. Dot leaders of a table of contents shrink to one dot,
 * stray glyphs go, a word the extraction spread over several pieces is joined where the book's own words say what it
 * was, and a run of capitals reads in title case.
 */

/** Four dots or more, spaced or not, or ellipses run together: a table of contents' leaders. */
const LEADER = /\s*(?:(?:[.·]\s*){4,}|…(?:\s*[.·…])+)\s*/gu;
/** A backslash, the replacement character, private-use glyphs, soft hyphens and zero-width characters. */
const GARBAGE = /\\|\uFFFD|[\uE000-\uF8FF]|\u00AD|\u200B|\u200C|\u200D|\uFEFF/gu;
const SPACES = /\s{2,}/gu;
const WORD = /(\p{L}[\p{L}'’]*)/u;
const CAPS = /^\p{Lu}+$/u;
const VOWEL = /[AEIOUYÀ-ÖØ-Ý]/u;
const NUMERAL = /^(?:I{1,3}|IV|VI{0,3}|IX|XI{0,3})$/u;
/** Words a title keeps in lower case unless one begins it. */
const SMALL = new Set(['a', 'an', 'and', 'as', 'at', 'but', 'by', 'for', 'from', 'in', 'nor', 'of', 'on', 'or', 'the', 'to', 'with']);
/** Three-letter words the book's word list is too short to hold (`searchNear` keeps four letters and more). */
const SHORT = new Set(['the', 'and', 'for', 'but', 'not', 'you', 'are', 'its', 'his', 'her', 'one', 'two', 'out', 'all', 'can', 'has', 'was', 'any']);
/** Two consonants that begin English words; a piece that begins with two others was cut from the word before it. */
const ONSETS = new Set(['bl', 'br', 'ch', 'cl', 'cr', 'dr', 'dw', 'fl', 'fr', 'gh', 'gl', 'gn', 'gr', 'kn', 'kr', 'ph', 'pl', 'pn', 'pr', 'ps', 'rh', 'sc', 'sh', 'sk', 'sl', 'sm', 'sn', 'sp', 'st', 'sw', 'th', 'tr', 'ts', 'tw', 'wh', 'wr']);
/** The most pieces one word is joined from. */
const MOST_PIECES = 6;
const EMPTY_WORDS: ReadonlySet<string> = new Set();
const END_CAPS = /^(\p{Lu}+)(\P{L}*)$/u;
const CUT_FIRST = /^\p{L}{2,}$/u;
const CUT_TAIL = /^(\p{Ll}{2,})(\P{L}*)$/u;

/** Whether the line is one of a table of contents or an index: a name, its leaders and a page. */
export function isContentsLine(parts: readonly SnippetPart[]): boolean {
  let hasDot = false;
  for (let i = 0; i < parts.length; i++) {
    const text = parts[i]!.text;
    if (text.includes('.') || text.includes('·') || text.includes('…')) {
      hasDot = true;
      break;
    }
  }
  if (!hasDot) return false;
  LEADER.lastIndex = 0;
  if (parts.length === 1) return LEADER.test(parts[0]!.text);
  let joined = '';
  for (let i = 0; i < parts.length; i++) joined += parts[i]!.text;
  return LEADER.test(joined);
}

const isConsonant = (letter: string | undefined): boolean => letter !== undefined && /\p{L}/u.test(letter) && !/[aeiouy]/u.test(letter);

/** Capital pieces with at least one single letter among them that make a word of the book, joined: `TWIL I GHT`. */
function joinCapitals(tokens: string[], at: number, words: ReadonlySet<string>): void {
  const first = tokens[at] ?? '';
  if (!first || !CAPS.test(first)) return;
  for (let last = Math.min(tokens.length - 1, at + 2 * (MOST_PIECES - 1)); last > at; last -= 2) {
    const end = END_CAPS.exec(tokens[last] ?? '');
    if (!end?.[1]) continue;
    let allCaps = true;
    let hasSingle = end[1].length === 1;
    let allShort = end[1].length <= 2;
    let word = '';
    for (let pos = at; pos < last; pos += 2) {
      const piece = tokens[pos] ?? '';
      if (!CAPS.test(piece)) {
        allCaps = false;
        break;
      }
      if (piece.length === 1) hasSingle = true;
      if (piece.length > 2) allShort = false;
      word += piece;
    }
    if (!allCaps || !hasSingle) continue;
    word += end[1];
    const folded = word.toLowerCase();
    if ((folded.length >= 4 && words.has(folded)) || (SHORT.has(folded) && allShort)) {
      tokens.splice(at, last - at + 1, `${word}${end[2] ?? ''}`);
      return;
    }
  }
}

/** A word cut in two whose second piece cannot begin a word, joined where the book holds the whole: `Unde rstands`. */
function joinCut(tokens: string[], at: number, words: ReadonlySet<string>): void {
  if (tokens[at + 1] !== ' ') return;
  const first = tokens[at] ?? '';
  const second = tokens[at + 2] ?? '';
  if (first.length < 2 || second.length < 2) return;
  const tail = CUT_TAIL.exec(second);
  if (!tail?.[1] || !CUT_FIRST.test(first)) return;
  const piece = tail[1];
  if (!isConsonant(piece[0]) || !isConsonant(piece[1]) || ONSETS.has(piece.slice(0, 2))) return;
  if (words.has(`${first}${piece}`.toLowerCase())) tokens.splice(at, 3, `${first}${piece}${tail[2] ?? ''}`);
}

/** Words spread over pieces, joined. */
function rejoin(text: string, words: ReadonlySet<string>): string {
  if (words.size === 0) return text;
  const tokens = text.split(/( )/u);
  for (let at = 0; at < tokens.length; at += 2) {
    joinCapitals(tokens, at, words);
    joinCut(tokens, at, words);
  }
  return tokens.join('');
}

/** Leaders shrink to a dot between what they join, and go where they begin or end the line. */
function shrinkLeaders(text: string, first: boolean, last: boolean): string {
  return text.replace(LEADER, (leader, offset: number) => {
    if ((first && offset === 0) || (last && offset + leader.length === text.length)) return '';
    return ' · ';
  });
}

function tidy(text: string, first: boolean, last: boolean, words: ReadonlySet<string>): string {
  const plain = shrinkLeaders(text.replace(GARBAGE, ''), first, last).replace(SPACES, ' ');
  return rejoin(plain, words);
}

interface Word {
  readonly part: number;
  readonly index: number;
  readonly text: string;
}

/** Two-letter words that are words, not abbreviations (`AC`, `HP`, `DM`), besides the small ones. */
const TWO = new Set(['am', 'be', 'do', 'go', 'he', 'if', 'is', 'it', 'me', 'my', 'no', 'so', 'up', 'us', 'we']);

/** Whether a capital word stays as it is in a title: a numeral, an abbreviation without a vowel or of two letters. */
const keepsCapitals = (word: string): boolean => {
  const lower = word.toLowerCase();
  return NUMERAL.test(word) || !VOWEL.test(word) || (word.length === 2 && !SMALL.has(lower) && !TWO.has(lower));
};

/** The capital words of a run of them, in title case; a lone capital word too, where it is long enough to be a word. */
function titleCaseRuns(pieces: string[][], match: readonly boolean[]): void {
  const runs: Word[][] = [[]];
  pieces.forEach((tokens, part) => tokens.forEach((text, index) => {
    if (!WORD.test(text)) {
      if (/\p{L}|\d/u.test(text)) runs.push([]);
      return;
    }
    if (CAPS.test(text.replace(/['’]/gu, ''))) runs.at(-1)?.push({ part, index, text });
    else runs.push([]);
  }));
  for (const run of runs) {
    const long = run.filter((word) => word.text.length >= 2);
    if (long.length < 2 && !(long.length === 1 && run.length === 1 && run[0] && run[0].text.length >= 4 && !keepsCapitals(run[0].text))) continue;
    run.forEach((word, at) => {
      const tokens = pieces[word.part];
      if (!tokens || match[word.part] || keepsCapitals(word.text)) return;
      const lower = word.text.toLowerCase();
      tokens[word.index] = at > 0 && SMALL.has(lower) ? lower : `${word.text.slice(0, 1)}${lower.slice(1)}`;
    });
  }
}

/** The line's parts, tidied; the matches untouched. `words`: the book's words, which say what a word spread over pieces was. */
export function cleanParts(parts: readonly SnippetPart[], words: ReadonlySet<string>): SnippetPart[] {
  const texts = parts.map((part, at) => (part.match ? part.text : tidy(part.text, at === 0, at === parts.length - 1, words)));
  const pieces = texts.map((text) => text.split(WORD));
  titleCaseRuns(pieces, parts.map((part) => part.match));
  return parts.flatMap((part, at) => {
    const text = part.match ? part.text : (pieces[at] ?? []).join('');
    return text === '' ? [] : [{ text, match: part.match }];
  });
}

/** A title found on a page, as a list shows it: tidied, a title in capitals in title case. */
export function cleanTitle(title: string): string {
  return cleanParts([{ text: title, match: false }], EMPTY_WORDS).map((part) => part.text).join('').trim();
}
