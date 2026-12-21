import { isWordCharAt } from './searchQuery';
import { bestMatch } from './sideSearch';

/**
 * A highlight's note as the side list shows it, pure: its words without the marks of its Markdown, and where it starts
 * so that what a search found in it is in view.
 */

/** Each Markdown mark a note may hold, and what of it is read. Single `_` stays: it joins names more often than it stresses. */
const MARKS: readonly (readonly [RegExp, string])[] = [
  [/!?\[\[[^\]|]*\|([^\]]*)\]\]/gu, '$1'],
  [/!?\[\[([^\]]*)\]\]/gu, '$1'],
  [/!?\[([^\]]*)\]\([^)]*\)/gu, '$1'],
  [/^[ \t]{0,3}#{1,6}[ \t]+/gmu, ''],
  [/^[ \t]{0,3}>[ \t]?/gmu, ''],
  [/^([ \t]*)[-*+][ \t]+\[[ xX]\][ \t]+/gmu, '$1'],
  [/^([ \t]*)[-*+][ \t]+/gmu, '$1• '],
  [/(\*\*|__|~~|==)(?=\S)(.+?)(?<=\S)\1/gu, '$2'],
  [/\*(?=\S)(.+?)(?<=\S)\*/gu, '$1'],
  [/`([^`]*)`/gu, '$1'],
];

const HAS_MARK = /[[#>*_+~=`-]/;
const BLANK_LINE = /\n[ \t]*(?=\n)/gu;
const MULTI_NL = /\n{2,}/gu;

/** The note's words and lines, without its Markdown's marks or blank lines. */
export function notePlain(note: string): string {
  if (!HAS_MARK.test(note)) {
    return note.includes('\n') ? note.replace(BLANK_LINE, '').replace(MULTI_NL, '\n').trim() : note.trim();
  }
  let plain = note;
  if (plain.includes('[')) {
    plain = plain.replace(MARKS[0]![0], MARKS[0]![1]).replace(MARKS[1]![0], MARKS[1]![1]).replace(MARKS[2]![0], MARKS[2]![1]);
  }
  if (plain.includes('#')) plain = plain.replace(MARKS[3]![0], MARKS[3]![1]);
  if (plain.includes('>')) plain = plain.replace(MARKS[4]![0], MARKS[4]![1]);
  if (plain.includes('-') || plain.includes('*') || plain.includes('+')) {
    plain = plain.replace(MARKS[5]![0], MARKS[5]![1]).replace(MARKS[6]![0], MARKS[6]![1]);
  }
  if (plain.includes('*') || plain.includes('_') || plain.includes('~') || plain.includes('=')) {
    plain = plain.replace(MARKS[7]![0], MARKS[7]![1]);
  }
  if (plain.includes('*')) plain = plain.replace(MARKS[8]![0], MARKS[8]![1]);
  if (plain.includes('`')) plain = plain.replace(MARKS[9]![0], MARKS[9]![1]);
  return plain.includes('\n') ? plain.replace(BLANK_LINE, '').replace(MULTI_NL, '\n').trim() : plain.trim();
}

/** About what the side list's three lines of a note hold: a match within them, on its first lines, is in view. */
const IN_VIEW = 100;
const IN_VIEW_LINES = 3;
/** About the words kept before a match further on, so that it reads in its sentence. */
const LEAD = 24;
/** A note longer than this many lines shows only a window around a match while searched, of this many lines. */
const LONG_LINES = 12;
const WINDOW_LINES = 8;

/** Where a match at `found` reads in its sentence: the line it is on, or a few words before it where that line begins long before. */
function leadIn(text: string, found: number): number {
  const line = text.lastIndexOf('\n', found - 1) + 1;
  if (found - line <= LEAD) return line;
  const space = text.indexOf(' ', found - LEAD);
  return space >= 0 && space < found ? space + 1 : found;
}

/**
 * Where `text` shown under its highlight starts: at its beginning, unless the best of what `words` find lies past its
 * first lines; then where that reads in its sentence.
 */
export function noteStart(text: string, words: readonly string[]): number {
  const found = bestMatch(text, words)?.start ?? null;
  if (found === null) return 0;
  if (found <= IN_VIEW) {
    let lines = 1;
    for (let at = text.indexOf('\n'); at >= 0 && at < found; at = text.indexOf('\n', at + 1)) {
      if (++lines > IN_VIEW_LINES) break;
    }
    if (lines <= IN_VIEW_LINES) return 0;
  }
  return leadIn(text, found);
}

/** The lines `text` takes where a line holds `perLine` characters: each of its own lines, wrapped. */
export function visualLines(text: string, perLine: number): number {
  let lines = 0;
  let start = 0;
  for (let nl = text.indexOf('\n'); nl >= 0; nl = text.indexOf('\n', start)) {
    const len = nl - start;
    lines += len <= perLine ? 1 : Math.ceil(len / perLine);
    start = nl + 1;
  }
  const tail = text.length - start;
  return lines + (tail <= perLine ? 1 : Math.ceil(tail / perLine));
}

/** About the characters a line holds, where `text` was seen to take `lines` lines: the fewest that fit it in them. */
export function charsPerLine(text: string, lines: number): number {
  const lengths: number[] = [];
  let start = 0;
  for (let nl = text.indexOf('\n'); nl >= 0; nl = text.indexOf('\n', start)) {
    lengths.push(nl - start);
    start = nl + 1;
  }
  lengths.push(text.length - start);
  let low = 1;
  let high = Math.max(1, text.length);
  while (low < high) {
    const middle = (low + high) >> 1;
    let total = 0;
    for (let i = 0; i < lengths.length; i++) {
      const len = lengths[i]!;
      total += len <= middle ? 1 : Math.ceil(len / middle);
      if (total > lines) break;
    }
    if (total <= lines) high = middle;
    else low = middle + 1;
  }
  return low;
}

/** Where `lines` lines of `perLine` characters, read from `from` towards `step` (1 on, -1 back), end in `text`. */
function walk(text: string, from: number, perLine: number, lines: number, step: 1 | -1): number {
  let line = 1;
  let column = 0;
  for (let at = from; step > 0 ? at < text.length : at > 0; at += step) {
    const char = text[step > 0 ? at : at - 1];
    column = char === '\n' ? 0 : column + 1;
    if (char === '\n' || column > perLine) {
      line++;
      if (char !== '\n') column = 1;
      if (line > lines) return at;
    }
  }
  return step > 0 ? text.length : 0;
}

/** Whether `at` falls inside a word of `text`, between two of its letters. */
const insideWord = (text: string, at: number): boolean => isWordCharAt(text, at - 1) && isWordCharAt(text, at);

/**
 * The piece of a long note shown while searched: a few lines from just before the best of what `words` find, cut at
 * words; `null` where all of it shows (it takes few lines, its lines' width is not known yet, or nothing is found).
 */
export function noteWindow(text: string, words: readonly string[], perLine: number | null): { readonly start: number; readonly end: number } | null {
  if (perLine === null || visualLines(text, perLine) <= LONG_LINES) return null;
  const best = bestMatch(text, words);
  if (!best) return null;
  let start = leadIn(text, best.start);
  // A match at the start of its line reads with the line before it.
  if (start > 0 && text[start - 1] === '\n') start = walk(text, start - 1, perLine, 1, -1);
  let end = Math.max(walk(text, start, perLine, WINDOW_LINES, 1), best.end);
  if (end >= text.length) start = Math.min(start, walk(text, text.length, perLine, WINDOW_LINES, -1));
  while (start > 0 && start < best.start && insideWord(text, start)) start++;
  while (end < text.length && end > best.end && insideWord(text, end)) end--;
  while (start < best.start && /\s/u.test(text[start] ?? '')) start++;
  while (end > best.end && /\s/u.test(text[end - 1] ?? '')) end--;
  return { start, end };
}
