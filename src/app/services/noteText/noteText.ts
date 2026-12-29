import { openLinkAt } from './brackets';
import type { Findings } from './findings';
import { hiddenIn } from './hiddenSpans';
import { withoutLinesOf } from './lastLook';

/** A text with each line break as `\n`: what reads a note's lines knows no other. */
const normal = (text: string): string => text.replace(/\r\n?/g, '\n');

/** The part of a text from `start` to `end` that is not hidden. */
function shownPart(text: string, hidden: Uint8Array, start: number, end: number): string {
  let shown = '';
  for (let at = start; at < end;) {
    const next = hidden.indexOf(hidden[at] === 1 ? 0 : 1, at);
    const to = next < 0 || next > end ? end : next;
    if (hidden[at] === 0) shown += text.slice(at, to);
    at = to;
  }
  return shown;
}

/** A hidden line this long is a sentence of the GM's; a shorter one may be a name that stands in a line for players too. */
const TELLING = 20;

/** The lines of the comments, without the marks around them. */
const commentLines = (text: string, { comments }: Findings): string[] => comments.flatMap(([from, to]) => text.slice(from, to).split('\n'))
  .map((line) => line.replace(/^(?:%%|<!--|\s)+|(?:%%|-->|\s)+$/g, '')).filter((line) => line.length >= TELLING);

/** The notes the GM's console was told of. */
const told = new Set<string>();

function tellDoubt(text: string, { doubt, doubtFrom }: Findings, name: string): void {
  const line = text.slice(0, doubtFrom).split('\n').length;
  const key = `${name}\n${line}`;
  if (doubt === null || told.has(key)) return;
  told.add(key);
  console.warn(`[Atlas] Players read "${name}" only up to line ${line}: where ${doubt} begins or ends there is not clear, so the rest may be yours alone.`);
}

/** A mark of a comment that is left once all comments are out: two halves came together. */
const MARK_LEFT = /%%|<!--/;

/**
 * How the picture of a printed page is marked that a book plugin put into a statblock's note
 * (`![[Bestiary/print/Hound.webp|atlas-print]]`): it is the GM's own copy of the book, which no player is sent.
 */
export const PRINTED_PAGE_MARK = 'atlas-print';
const PRINTED_PAGE = new RegExp(`!\\[\\[[^\\]\\n|]*\\|${PRINTED_PAGE_MARK}\\]\\]`, 'g');

function shownOf(text: string, findings: Findings, start: number, end: number, name: string): string {
  if (findings.doubtFrom < end) tellDoubt(text, findings, name);
  const all = shownPart(text, findings.hidden, start, Math.min(end, findings.doubtFrom));
  const left = all.search(MARK_LEFT);
  let shown = left < 0 ? all : all.slice(0, left);
  // A text that ends within a link would tell half of where it leads
  if (left >= 0 || findings.doubtFrom < end) for (let at = openLinkAt(shown); at >= 0; at = openLinkAt(shown)) shown = shown.slice(0, at);
  return withoutLinesOf(shown.replace(PRINTED_PAGE, ''), commentLines(text, findings)).trim();
}

/**
 * The part of a note from `start` to `end` that players may read: without the GM's comments, what its
 * HTML hides, the blocks plugins read and pictures of printed pages, found in the whole note from `from` (past its properties),
 * since one may open before the part or close after it. Where it is in doubt what is hidden, the note
 * ends for them, and the GM's console says so once, by `name`. Null where the line the part stands
 * under is itself hidden or comes after such a place.
 */
export function noteTextForPlayers(content: string, from: number, start: number, end: number, name: string): string | null {
  const text = normal(content);
  const [bodyStart, partStart, partEnd] = [from, start, end].map((at) => normal(content.slice(0, at)).length) as [number, number, number];
  const findings = hiddenIn(text, bodyStart);
  const heading = text.lastIndexOf('\n', partStart - 1) + 1;
  const isGone = partStart > bodyStart && (findings.hidden[heading] === 1 || findings.doubtFrom < partStart);
  if (isGone && findings.doubtFrom < partStart) tellDoubt(text, findings, name);
  return isGone ? null : shownOf(text, findings, partStart, partEnd, name);
}

/** A text that is no note's own (a property, an item's description) without the comments the GM wrote for themselves and what its HTML hides, trimmed. */
export function withoutComments(written: string, name: string): string {
  const text = normal(written);
  return shownOf(text, hiddenIn(text, 0, false), 0, text.length, name);
}

/** What a comment, or an element of HTML that hides its words, begins with. */
const MAY_HIDE = /%%|<[a-z!?/]/i;

/**
 * A value or a name players read, without what the GM wrote in it for themselves (`withoutComments`); the very text where
 * nothing is left out.
 */
export function textForPlayers(text: string, name: string): string {
  if (!MAY_HIDE.test(text)) return text;
  const shown = withoutComments(text, name);
  return shown === text.replace(/\r\n?/g, '\n').trim() ? text : shown;
}
