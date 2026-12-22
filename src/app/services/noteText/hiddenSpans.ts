import { blockEnd, codeSpanEnd, containerEnd, fenceAt, htmlEnd, noteLines, type NoteLine } from './noteLines';

/** Fences whose words are a text to read, whatever they name: admonitions and plain text. */
const READABLE = /^(?:ad-.*|text|txt|md|markdown)$/i;
/** Whether a fenced block is one a plugin reads (a statblock, a query): Obsidian shows what the plugin makes of it, never its words. */
export const isPluginBlock = (language: string): boolean => language !== '' && !READABLE.test(language);

type Hide = (from: number, to: number) => void;

const COMMENT = /%%|<!--/g;
const TOKEN = /\\[`\\]|`|%%|<!--/g;
const closingOf = (opening: string): string => (opening === '%%' ? '%%' : '-->');

/** The end of the comment `opening` begins at `at`, or -1 where it does not close before `end`. */
function commentEnd(text: string, at: number, opening: string, end: number): number {
  const closing = closingOf(opening);
  const found = text.indexOf(closing, at + opening.length);
  return found < 0 || found + closing.length > end ? -1 : found + closing.length;
}

/** Hides the comments that begin and end within code: whether it is code may be read one way or the other, a whole comment is the GM's either way. */
function hideWhole(text: string, from: number, to: number, hide: Hide): void {
  COMMENT.lastIndex = from;
  for (let found = COMMENT.exec(text); found !== null && found.index < to; found = COMMENT.exec(text)) {
    const end = commentEnd(text, found.index, found[0], to);
    if (end < 0) continue;
    hide(found.index, end);
    COMMENT.lastIndex = end;
  }
}

/** How far the end mark of a comment that begins at `at` may stand, and whether one without an end mark hides all up to there (`unclosed`) or is a word like any other. */
type Reach = (at: number) => { readonly end: number; readonly unclosed: boolean };

/**
 * Reads a run of words from `from` to `to`, its code spans and comments in the order they open.
 * Returns where it stopped: after a comment the run begins with, which is a block of its own, or past
 * `to` where a comment ends there.
 */
function readRun(text: string, from: number, to: number, reach: Reach, hide: Hide): number {
  let at = from;
  while (at < to) {
    TOKEN.lastIndex = at;
    const found = TOKEN.exec(text);
    if (found === null || found.index >= to) return to;
    const [token] = found;
    at = found.index + token.length;
    if (token === '`') {
      const span = codeSpanEnd(text, found.index, to);
      at = span.end ?? found.index + span.marks;
      if (span.end !== null) hideWhole(text, found.index, span.end, hide);
    } else if (token === '%%' || token === '<!--') {
      const { end: last, unclosed } = reach(found.index);
      const end = commentEnd(text, found.index, token, last);
      if (end < 0 && !unclosed) continue;
      at = end < 0 ? last : end;
      hide(found.index, at);
      if (found.index === from) return at;
    }
  }
  return at;
}

/** How a note's comments are paired: how far one reaches, by the block it stands in (from line `index`, whose last line ends at `to`). */
type Pairing = (lines: readonly NoteLine[], index: number, to: number) => Reach;

/** Reads a block of HTML from line `index` to `after`: it holds no code, so a mark in it is a mark; a browser's comment without an end takes the rest of it. */
function readHtml(text: string, lines: readonly NoteLine[], index: number, after: number, blocks: boolean, hide: Hide): void {
  const from = lines[index]?.at ?? text.length;
  const to = lines[after - 1]?.to ?? text.length;
  hideWhole(text, from, to, hide);
  const open = text.lastIndexOf('<!--', to);
  if (open >= from && commentEnd(text, open, '<!--', to) < 0) hide(open, to);
  for (let line = index; blocks && line < after; line += 1) {
    const fence = fenceAt(text, lines, line)?.fence;
    if (fence !== undefined && isPluginBlock(fence.language)) hide(fence.from, fence.to);
  }
}

/** Reads a note block by block, a fence whole: one a plugin reads is hidden where `blocks` says so; `html`: whether blocks of HTML are read as such. */
function readNote(text: string, written: readonly NoteLine[], pairing: Pairing, html: boolean, blocks: boolean, hide: Hide): void {
  const lines = [...written];
  for (let index = 0; index < lines.length;) {
    const line = lines[index];
    if (line === undefined) return;
    const fenced = fenceAt(text, lines, index);
    if (fenced !== null) {
      if (blocks && isPluginBlock(fenced.fence.language)) hide(fenced.fence.from, fenced.fence.to);
      else hideWhole(text, fenced.fence.from, fenced.fence.to, hide);
      index = fenced.next;
      continue;
    }
    const after = html ? htmlEnd(text, lines, index) : null;
    if (after !== null) {
      readHtml(text, lines, index, after, blocks, hide);
      index = after;
      continue;
    }
    const next = blockEnd(text, lines, index);
    const to = lines[next - 1]?.to ?? text.length;
    let at = readRun(text, line.at, to, pairing(lines, index, to), hide);
    if (at > line.at) while (at < to && (text[at] === ' ' || text[at] === '\t')) at += 1;
    if (at === to) index = next;
    while (at > (lines[index]?.to ?? Infinity)) index += 1;
    // What follows a comment on the line of its end mark begins a block of its own
    const last = lines[index];
    if (last !== undefined && at > last.at) lines[index] = { ...last, from: at, at };
  }
}

/** Obsidian's reading view: a comment stays within its paragraph, but one that begins a block goes on to its end mark, at most to the end of its quote or item. */
const asReadingView = (text: string): Pairing => (lines, index, to) => (at) => (
  at === lines[index]?.at ? { end: lines[containerEnd(text, lines, index) - 1]?.to ?? text.length, unclosed: true } : { end: to, unclosed: false }
);

/** Obsidian's editor: a comment goes on to its end mark wherever that stands, else to the note's end. */
const asEditor = (text: string): Pairing => () => () => ({ end: text.length, unclosed: true });

/**
 * Marks what of a note is not for players: the GM's comments (`%% %%`, `<!-- -->`) and, unless
 * `blocks` is false, the fenced blocks plugins read. Obsidian's reading view and its editor pair
 * comments differently once a mark stands alone (`50%% off`), and one such mark must not turn the
 * comment after it inside out. So a text is hidden where either reading hides it, and between two
 * marks on one line.
 */
export function hiddenIn(text: string, start = 0, blocks = true): Uint8Array {
  const hidden = new Uint8Array(text.length);
  const lines = noteLines(text, start);
  const hide: Hide = (from, to) => void hidden.fill(1, from, to);
  readNote(text, lines, asReadingView(text), true, blocks, hide);
  readNote(text, lines, asEditor(text), false, blocks, hide);
  for (const line of lines) readRun(text, line.at, line.to, () => ({ end: line.to, unclosed: false }), hide);
  return hidden;
}
