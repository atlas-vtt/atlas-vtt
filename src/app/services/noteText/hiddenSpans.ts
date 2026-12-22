import { blockEnd, codeSpanEnd, containerEnd, fenceAt, htmlEnd, noteLines, restOfLine, type NoteLine } from './noteLines';

/** Fences whose words are a text to read, whatever they name: admonitions and plain text. */
const READABLE = /^(?:ad-.*|text|txt|md|markdown)$/i;
/** Whether a fenced block is one a plugin reads (a statblock, a query): Obsidian shows what the plugin makes of it, never its words. */
export const isPluginBlock = (language: string): boolean => language !== '' && !READABLE.test(language);

/** The name a block is linked by, at the end of its last line (`^orlok-is-the-heir`), which reading view never shows. */
const BLOCK_NAME = /(?:^|[ \t])\^[a-z0-9-]+[ \t]*$/i;

type Hide = (from: number, to: number) => void;

const COMMENT = /%%|<!--/g;
const TOKEN = /\\[`\\]|`|%%|<!--/g;
const closingOf = (opening: string): string => (opening === '%%' ? '%%' : '-->');

/** The end of the comment `opening` begins at `at`, or -1 where it does not close before `end`. */
function commentEnd(text: string, at: number, opening: string, end: number): number {
  const from = at + opening.length;
  const found = text.slice(from, end).indexOf(closingOf(opening));
  return found < 0 ? -1 : from + found + closingOf(opening).length;
}

/** Hides the comments that begin and end within code: whether it is code may be read one way or the other, a whole comment is the GM's either way. Returns where the first of each kind without an end mark there begins. */
function hideWhole(text: string, from: number, to: number, hide: Hide): ReadonlyMap<string, number> {
  const code = text.slice(from, to);
  const open = new Map<string, number>();
  let last = 0;
  for (const found of code.matchAll(COMMENT)) {
    if (found.index < last || open.has(found[0])) continue;
    const end = commentEnd(code, found.index, found[0], code.length);
    if (end < 0) {
      open.set(found[0], from + found.index);
      continue;
    }
    hide(from + found.index, from + end);
    last = end;
  }
  return open;
}

/** How far the end mark of a comment that begins at `at` may stand, and whether one without an end mark hides all up to there (`unclosed`) or is a word like any other. */
type Reach = (at: number) => { readonly end: number; readonly unclosed: boolean };

/**
 * Reads a run of words from `from` to `to`, its code spans and comments in the order they open.
 * Returns where it stopped: after a comment the run begins with, which is a block of its own, or past
 * `to` where a comment ends there.
 */
function readRun(text: string, from: number, to: number, reach: Reach, hide: Hide): number {
  const run = text.slice(from, to);
  // The marks nothing closes any more before the run ends, looked for once
  const open = new Set<string>();
  let at = from;
  for (const found of run.matchAll(TOKEN)) {
    const start = from + found.index;
    const [token] = found;
    if (start < at) continue;
    at = start + token.length;
    if (token === '`') {
      const span = codeSpanEnd(run, found.index, run.length);
      at = from + (span.end ?? found.index + span.marks);
      if (span.end !== null) hideWhole(text, start, at, hide);
    } else if ((token === '%%' || token === '<!--') && !open.has(token)) {
      const { end: last, unclosed } = reach(start);
      const end = commentEnd(text, start, token, last);
      if (end < 0 && !unclosed) {
        open.add(token);
        continue;
      }
      at = end < 0 ? last : end;
      hide(start, at);
      if (start === from || at > to) return at;
    }
  }
  return Math.max(at, to);
}

/** How a note's comments are paired: how far one reaches, by the block it stands in (from line `index`, whose last line ends at `to`). */
type Pairing = (lines: readonly NoteLine[], index: number, to: number) => Reach;

/** Hides the blocks a plugin reads that begin between line `index` and `after`, in what Markdown takes for other code or for HTML. */
function hidePluginBlocks(text: string, lines: readonly NoteLine[], index: number, after: number, hide: Hide): void {
  for (let line = index; line < after; line += 1) {
    const fence = fenceAt(text, lines, line)?.fence;
    if (fence !== undefined && isPluginBlock(fence.language)) hide(fence.from, fence.to);
  }
}

/** Reads a block of HTML from line `index` to `after`: it holds no code, so a mark in it is a mark; a comment that does not end in it takes the rest of it, and goes on to its end mark where there is one. */
function readHtml(text: string, lines: readonly NoteLine[], index: number, after: number, hide: Hide): void {
  const from = lines[index]?.at ?? text.length;
  const to = lines[after - 1]?.to ?? text.length;
  for (const [opening, open] of hideWhole(text, from, to, hide)) hide(open, Math.max(to, commentEnd(text, open, opening, text.length)));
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
      if (blocks) {
        hide(fenced.fence.info, fenced.fence.infoEnd);
        hidePluginBlocks(text, lines, index + 1, fenced.next, hide);
      }
      index = fenced.next;
      continue;
    }
    const after = html ? htmlEnd(text, lines, index) : null;
    if (after !== null) {
      readHtml(text, lines, index, after, hide);
      if (blocks) hidePluginBlocks(text, lines, index, after, hide);
      index = after;
      continue;
    }
    const next = blockEnd(text, lines, index);
    const to = lines[next - 1]?.to ?? text.length;
    const at = readRun(text, line.at, to, pairing(lines, index, to), hide);
    while (at > (lines[index]?.to ?? Infinity)) index += 1;
    // What follows a comment on the line of its end mark begins a block of its own
    const last = lines[index];
    if (last !== undefined && text.slice(at, last.to).trim() !== '') lines[index] = restOfLine(text, last, at);
    else index += 1;
  }
}

const FOOTNOTE = /\[\^([^\]\s]+)\]/g;

/** Hides the footnotes no word players read refers to, which reading view leaves out, each with what is indented under it. */
function hideUnusedFootnotes(text: string, lines: readonly NoteLine[], hidden: Uint8Array, hide: Hide): void {
  const notes = new Map<number, string>();
  const used = new Set<string>();
  const begins = new Set(lines.map((line) => line.at));
  for (const { 0: mark, 1: name = '', index } of text.matchAll(FOOTNOTE)) {
    if (begins.has(index) && text[index + mark.length] === ':') notes.set(index, name.toLowerCase());
    else if (hidden[index] === 0) used.add(name.toLowerCase());
  }
  for (const [index, line] of notes.size === 0 ? [] : lines.entries()) {
    const name = notes.get(line.at);
    if (name === undefined || used.has(name)) continue;
    let next = index;
    let after = index;
    do {
      next = blockEnd(text, lines, after);
      after = next;
      while (lines[after] !== undefined && text.slice(lines[after]?.from, lines[after]?.to).trim() === '') after += 1;
    } while ((lines[after]?.indent ?? 0) >= 2);
    hide(line.at, lines[next - 1]?.to ?? text.length);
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
 * `blocks` is false, the fenced blocks plugins read, what a fence says after its language, the names
 * of blocks and unused footnotes. Obsidian's reading view and its editor pair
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
  for (const line of lines) {
    for (let at = line.at; at < line.to;) at = readRun(text, at, line.to, () => ({ end: line.to, unclosed: false }), hide);
    const name = blocks ? BLOCK_NAME.exec(text.slice(line.at, line.to)) : null;
    if (name !== null) hide(line.at + name.index, line.to);
  }
  if (blocks) hideUnusedFootnotes(text, lines, hidden, hide);
  return hidden;
}
