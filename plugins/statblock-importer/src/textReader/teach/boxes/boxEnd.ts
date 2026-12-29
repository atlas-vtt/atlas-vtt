import type { BookLine } from '../../../detect/detectTypes';
import { endsSentence } from '../../../detect/textNorm';
import { LARGER_LINE_PT, RECORD_GAP_LINES } from '../../../rules/thresholds';
import type { BoxBook } from './boxTypes';
import type { BoxColumn, TextRow } from './boxRows';
import { kinOf } from './boxKin';
import { SHARED, clean, gapOver, heads, mayName, PARAGRAPH, sameParagraph, labelsUnder, reachOf, rowSize, styleOf } from './boxStart';

/**
 * Where a statblock ends near the foot of a box drawn over it. It ends for certain before the next
 * start set as its own name, before a heading larger than its name, where a printed box ends and at a
 * wide gap. Short of that a box that cuts its text goes on while the rows below are set as the rows
 * above are, or hold labels of the Book, and a box that ends between two paragraphs is believed unless
 * labels follow. Rows at the foot set as nothing above them after a gap are the page's, not the
 * statblock's. Pure.
 */

function first(row: TextRow | undefined): BookLine | undefined {
  return row?.lines[0];
}

/** Row `at` starts another statblock, or something above statblocks. */
export function startsAnother(book: BoxBook, column: BoxColumn, name: BookLine | undefined, start: number, at: number): boolean {
  const line = first(column.rows[at]);
  if (!name || !line || !mayName(book, line)) return false;
  if (styleOf(line) !== styleOf(name) || !mayName(book, name) || gapOver(column.rows, at + 1) > RECORD_GAP_LINES) return false;
  const above = first(column.rows[at - 1]);
  if (at === start + 1 && above === name && above && styleOf(above) === styleOf(line)) return false;
  const mine = labelsUnder(book, name);
  // Without labels to share, a heading like the name inside the box may head a part of the statblock.
  if (mine.size === 0) return at > column.to;
  return [...labelsUnder(book, line)].filter((label) => mine.has(label)).length >= Math.min(SHARED, mine.size);
}

function labelsOf(book: BoxBook, row: TextRow | undefined): string[] {
  return (row?.lines ?? []).flatMap((line) => book.labels[line.index] ?? []);
}

/** Rows a repeated stat line's own name and kind may take over it. */
const HEAD_ROWS = 4;

/** The row before the next statblock where row `at` opens its stats: it holds the labels the first stat line of the rows from `start` holds. Null for any other row. */
function beforeRepeat(book: BoxBook, rows: readonly TextRow[], start: number, at: number): number | null {
  const opening = new Set(labelsOf(book, rows.slice(start, at).find((row) => labelled(book, row))));
  const again = labelsOf(book, rows[at]).filter((label) => opening.has(label)).length;
  if (opening.size === 0 || again < Math.max(opening.size === 1 ? 1 : 2, opening.size / 2)) return null;
  for (let head = at; head > Math.max(start, at - HEAD_ROWS); head--) {
    const line = first(rows[head]);
    if (gapOver(rows, head) > PARAGRAPH || (line && mayName(book, line))) return head - 1;
  }
  return at - 1;
}

/** A printed box opens with row `at` as its title: no other line in it is set as that one, or larger. */
function fillsBox(book: BoxBook, rows: readonly TextRow[], at: number): boolean {
  const title = first(rows[at]);
  const own = title?.container ?? null;
  if (!title || own === null || rows[at - 1]?.lines.some((line) => line.container === own)) return false;
  return rows.slice(at + 1).every((row) => row.lines.every((line) => line.container !== own || !mayName(book, line) || (styleOf(line) !== styleOf(title) && line.size <= title.size + LARGER_LINE_PT)));
}

/** The last row of the printed box row `at` stands in. */
function lastInBox(rows: readonly TextRow[], at: number): number {
  const own = first(rows[at])?.container ?? null;
  return rows.reduce((last, row, index) => (row.lines.some((line) => line.container === own) ? index : last), at);
}

/** The last row before the statblock starting at `start` must end. */
export function hardEnd(book: BoxBook, column: BoxColumn, name: BookLine | undefined, start: number): number {
  const { rows } = column;
  const container = first(rows[start])?.container ?? null;
  for (let at = start + 1; at < rows.length; at++) {
    const row = rows[at];
    if (!row || startsAnother(book, column, name, start, at)) return at - 1;
    if (at <= column.to) continue;
    const line = first(row);
    if (name && line && line.size > name.size + LARGER_LINE_PT && mayName(book, line)) return at - 1;
    if (container !== null && row.lines.every((line) => line.container !== container)) return at - 1;
    if (gapOver(rows, at) > RECORD_GAP_LINES && at > start + 1) return at - 1;
  }
  return rows.length - 1;
}

function labelled(book: BoxBook, row: TextRow | undefined): boolean {
  return (row?.lines ?? []).some((line) => (book.labels[line.index] ?? []).length > 0);
}

/** The first row of a further part of a statblock: the box's own, or those over it that run into it where the edge cuts them off. */
export function furtherStart(book: BoxBook, column: BoxColumn, top: number, bottom: number): number {
  const { rows, from, to } = column;
  const seen = new Set(rows.slice(from, to + 1).flatMap((row) => row.lines.map(styleOf)));
  const reach = reachOf(top, bottom, rowSize(rows[from]));
  const kept = clean(rows, top);
  let start = from;
  for (let at = from - 1; at >= 0 && top - (rows[at]?.box[1] ?? 0) <= reach; at--) {
    const row = rows[at];
    const runsOn = sameParagraph(rows, at + 1);
    if (!row || !(runsOn || (!kept && (labelled(book, row) || row.lines.some((line) => seen.has(styleOf(line))))))) break;
    start = at;
  }
  return start;
}

/** A gap this much wider than every gap in the statblock above it ends the statblock. */
const WIDER = 1.3;

/** A heading stands at most this far, in text sizes, over the text it heads. */
const HEADED = 2;

/**
 * The last row before what the foot of the box took in by accident, or null where it took in
 * nothing: a heading over text beyond the box, or a paragraph the edge cuts that stands apart from the
 * rows above further than any of them do from each other, or in a style none of them has.
 */
function footCut(book: BoxBook, column: BoxColumn, start: number, top: number, bottom: number): number | null {
  const { rows, to } = column;
  const reach = reachOf(top, bottom, rowSize(rows[to]));
  const foot = first(rows[to]);
  const beyond = first(rows[to + 1]);
  if (foot && beyond && to > start + 1 && mayName(book, foot) && heads(foot, beyond) && gapOver(rows, to) > PARAGRAPH && gapOver(rows, to + 1) <= HEADED) return to - 1;
  const container = first(rows[start])?.container ?? null;
  for (let at = to; container !== null && at > start && bottom - (rows[at]?.box[1] ?? 0) <= reach; at--) {
    if (rows[at]?.lines.every((line) => line.container !== container) && rows[at - 1]?.lines.some((line) => line.container === container)) return at - 1;
  }
  const cuts = !clean(rows, bottom) || (rows[to + 1] !== undefined && gapOver(rows, to + 1) <= PARAGRAPH);
  if (!cuts) return null;
  for (let at = Math.max(start + 2, 1); at <= to; at++) {
    if (bottom - (rows[at]?.box[1] ?? 0) > reach || gapOver(rows, at) <= PARAGRAPH) continue;
    const above = rows.slice(start, at);
    const styles = new Set(above.flatMap((row) => row.lines.map(styleOf)));
    const widest = Math.max(0, ...above.slice(2).map((_, step) => gapOver(rows, start + 2 + step)));
    const rest = rows.slice(at, to + 1);
    if (rest.some((row) => labelled(book, row))) continue;
    if (gapOver(rows, at) > WIDER * widest || rest.every((row) => row.lines.every((line) => !styles.has(styleOf(line))))) return at - 1;
  }
  return null;
}

/** Rows in a style of the statblock's kin go on with it over a gap up to this, in text sizes. */
const KIN_GAP = 2.5;

/** Row `at` opens in the style the row over it opens in. */
function sameStyle(rows: readonly TextRow[], at: number): boolean {
  const above = first(rows[at - 1]);
  const line = first(rows[at]);
  return above !== undefined && line !== undefined && styleOf(above) === styleOf(line);
}

/** The last row of the statblock starting at `start` in a box from `top` to `bottom`. */
export function endRow(book: BoxBook, column: BoxColumn, name: BookLine | undefined, start: number, top: number, bottom: number): number {
  const { rows, to } = column;
  const stop = hardEnd(book, column, name, start);
  if (stop <= to) return Math.max(start, stop);
  if (fillsBox(book, rows, start) && lastInBox(rows, start) > to) return Math.min(stop, lastInBox(rows, start));
  const cut = footCut(book, column, start, top, bottom);
  if (cut !== null) return cut;
  const seen = new Set(rows.slice(start, to + 1).flatMap((row) => row.lines.map(styleOf)));
  const kept = clean(rows, bottom);
  const kin = kinOf(book, name);
  let end = to;
  for (let at = to + 1; at <= stop; at++) {
    const row = rows[at];
    if (!row) break;
    const holds = labelled(book, row);
    const known = row.lines.some((line) => seen.has(styleOf(line)));
    const ended = endsSentence(rows[at - 1]?.lines[0]?.text ?? '');
    const tight = gapOver(rows, at) <= PARAGRAPH;
    const ours = !kept && gapOver(rows, at) <= KIN_GAP && row.lines.some((line) => (tight ? kin.styles : kin.afterGap).has(styleOf(line)));
    // Where the user's edge cuts nothing they saw what follows, and only what runs on without a gap goes against them.
    if (kept && at === to + 1 && !(tight && (holds || (!ended && (sameStyle(rows, at) || (known && sameParagraph(rows, at))))))) break;
    const repeat = holds ? beforeRepeat(book, rows, start, at) : null;
    if (repeat !== null) return Math.max(to, Math.min(end, repeat));
    if (holds || ours || (tight && (ended ? known : known || sameParagraph(rows, at)))) end = at;
    else break;
  }
  return end;
}
