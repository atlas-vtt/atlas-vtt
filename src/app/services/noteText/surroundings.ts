import type { Fences } from './fences';
import { isBlank, type NoteLine } from './noteLines';

/** Tags that begin a block of HTML, in which Markdown is not read. */
const HTML_BLOCK = /^<\/?(?:address|article|aside|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|h[1-6]|head|header|hr|html|iframe|li|link|main|menu|nav|ol|optgroup|option|p|pre|script|section|style|summary|table|tbody|td|textarea|tfoot|th|thead|title|tr|ul)(?=[\s/>]|$)/i;
/** Any other tag begins one where it stands on a line alone, and so does what is no tag. */
const HTML_ALONE = /^<(?:[?!](?!--)|\/?[a-z][^<>]*>\s*$)/i;
const TAG_START = /<(?=[a-z/?!])(?!!--)/gi;
/** A tag as it should be written, whole: its name, its attributes, and the slash of one that closes itself. */
export const TAG = /<([a-z][a-z0-9:_.-]*)((?:\s+[^\s"'<>/=]+(?:\s*=\s*(?:"[^"<>]*"|'[^'<>]*'|[^\s"'=<>`]+))?)*)\s*(\/?)>/iy;
const CLOSING_TAG = /<\/[a-z][a-z0-9:_.-]*\s*>/iy;
/** An address of the web in angle brackets. */
export const WEB_LINK = /<((?:https?|mailto):[^\s<>]*|[^\s<>@:/]+@[^\s<>]+)>/iy;

/** Where the well-formed tag, end tag or address in angle brackets at `at` ends; null where none stands there. */
export function tagEnd(text: string, at: number): number | null {
  for (const pattern of [TAG, CLOSING_TAG, WEB_LINK]) {
    pattern.lastIndex = at;
    if (pattern.test(text)) return pattern.lastIndex;
  }
  return null;
}

/** Marks what stands in something else than plain words. */
type Mark = (from: number, to: number) => void;

/** Reads the code spans of a line; false where its backticks are not all paired one with the next. */
function readCode(text: string, line: NoteLine, mark: Mark): boolean {
  const runs = [...text.slice(line.from, line.to).matchAll(/\\?`+/g)];
  for (let index = 0; index < runs.length; index += 2) {
    const [open, close] = [runs[index], runs[index + 1]];
    if (open === undefined || close === undefined || open[0] !== close[0] || open[0].startsWith('\\')) return false;
    mark(line.from + open.index, line.from + close.index + close[0].length);
  }
  return true;
}

/** Reads the brackets of links, one that nothing closes to the end. */
function readLinks(text: string, from: number, to: number, mark: Mark): void {
  let [open, address, start] = [0, false, to];
  const brackets = /\]\(|[[\])]/g;
  brackets.lastIndex = from;
  for (let found = brackets.exec(text); found !== null && found.index < to; found = brackets.exec(text)) {
    const inside = open > 0 || address;
    if (!inside) start = found.index;
    if (found[0] === '[') open += 1;
    else if (found[0] === ')') address = false;
    else {
      open = Math.max(0, open - 1);
      address ||= found[0] === '](';
    }
    if (inside && open === 0 && !address) mark(start, brackets.lastIndex);
  }
  if (open > 0 || address) mark(start, to);
}

/**
 * Reads lines that follow each other without a blank one or a fence between them: no code, link, tag
 * or formula within a line goes beyond them. What is not written as it should be makes everything
 * after it something else. Returns whether a block of formulas (`$$`) is open where they end.
 */
function readGroup(text: string, lines: readonly NoteLine[], formula: boolean, mark: Mark): boolean {
  const from = lines[0]?.from ?? text.length;
  const to = lines[lines.length - 1]?.to ?? text.length;
  const words = text.slice(from, to);
  readLinks(text, from, to, mark);
  const torn = lines.find((line) => {
    const own = text.slice(line.at, line.to);
    return HTML_BLOCK.test(own) || HTML_ALONE.test(own) || !readCode(text, line, mark);
  });
  if (torn !== undefined) mark(torn.from, to);
  for (const { index } of words.matchAll(TAG_START)) {
    const end = tagEnd(text, from + index);
    mark(from + index, end ?? to);
    if (end === null) break;
  }
  const [open, close] = [words.indexOf('$'), words.lastIndexOf('$')];
  if (open !== close) mark(from + open, from + close + 1);
  const changes = (words.match(/\$\$/g)?.length ?? 0) % 2 === 1;
  if (formula || changes) mark(formula ? from : from + words.indexOf('$$'), to);
  return formula !== changes;
}

/** Marks what of a note stands in something else than plain words, or may do so: fences, code, links, tags, blocks of HTML and formulas. A comment's mark there may be one or not. */
export function notInWords(text: string, lines: readonly NoteLine[], { all, torn }: Fences): Uint8Array {
  const marked = new Uint8Array(text.length);
  const mark: Mark = (from, to) => void marked.fill(1, from, to);
  for (const { from, to } of all) mark(from, to);
  if (torn < text.length) mark(torn, text.length);
  const fenced = new Set(all.flatMap(({ first, last }) => Array.from({ length: last - first + 1 }, (_, index) => first + index)));
  let formula = false;
  let group: NoteLine[] = [];
  for (const [index, line] of lines.entries()) {
    const apart = isBlank(line) || fenced.has(index);
    if (!apart) group.push(line);
    if (group.length === 0 || !(apart || index === lines.length - 1)) continue;
    formula = readGroup(text, group, formula, mark);
    group = [];
  }
  return marked;
}
