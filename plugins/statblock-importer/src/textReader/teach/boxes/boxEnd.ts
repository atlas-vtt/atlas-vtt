import type { BookLine } from '../../../detect/detectTypes';
import { endsSentence } from '../../../detect/textNorm';
import { LARGER_LINE_PT, RECORD_GAP_LINES } from '../../../rules/thresholds';
import type { BoxBook } from './boxTypes';
import type { BoxColumn, TextRow } from './boxRows';
import { kinOf } from './boxKin';
import { SHARED, clean, gapOver, heads, isHeading, mayName, PARAGRAPH, sameParagraph, labelsUnder, reachOf, rowSize, styleOf } from './boxStart';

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

/** The first row of a further part of a statblock: the box's own, or those over it the edge cuts off from it. */
export function furtherStart(book: BoxBook, column: BoxColumn, top: number, bottom: number): number {
  const { rows, from, to } = column;
  if (clean(rows, top) && !sentenceOn(rows, from)) return from;
  const seen = new Set(rows.slice(from, to + 1).flatMap((row) => row.lines.map(styleOf)));
  const reach = reachOf(top, bottom, rowSize(rows[from]));
  let start = from;
  for (let at = from - 1; at >= 0 && top - (rows[at]?.box[1] ?? 0) <= reach; at--) {
    const row = rows[at];
    if (!row || !(sentenceOn(rows, at + 1) || sameParagraph(rows, at + 1) || labelled(book, row) || row.lines.some((line) => seen.has(styleOf(line))))) break;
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
  if (foot && beyond && to > start + 1 && isHeading(book, foot) && heads(foot, beyond) && gapOver(rows, to) > PARAGRAPH && gapOver(rows, to + 1) <= HEADED) return to - 1;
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

function setAsName(book: BoxBook, name: BookLine | undefined, line: BookLine | undefined): boolean {
  return name !== undefined && line !== undefined && styleOf(line) === styleOf(name) && mayName(book, name) && mayName(book, line);
}

/** Row `at` goes on with a sentence of the row over it: it opens with a small letter, right under it. */
export function sentenceOn(rows: readonly TextRow[], at: number): boolean {
  const above = first(rows[at - 1]);
  const line = first(rows[at]);
  return above !== undefined && line !== undefined && gapOver(rows, at) <= PARAGRAPH && /^\p{Ll}/u.test(line.text.trim()) && !endsSentence(above.text);
}

/** The row the sentence in row `at` ends in. */
function sentenceEnd(rows: readonly TextRow[], at: number): number {
  let end = at;
  while (sentenceOn(rows, end + 1)) end++;
  return end;
}

function headsNext(book: BoxBook, rows: readonly TextRow[], at: number): boolean {
  const line = first(rows[at]);
  return line !== undefined && isHeading(book, line) && gapOver(rows, at) > PARAGRAPH;
}

/** Rows ahead a stat its kin nearly always print may stand for the statblock to go on that far. */
const AHEAD = 4;
/** Its first stat lines, whose labels it prints once: one of them again is another statblock's. */
const OPENING = 3;
/** An edge drawn a little short leaves out at most this share of the box's height, or one row. */
const SHORT_BY = 0.28;

/**
 * The last row of the statblock starting at `start` in a box from `top` to `bottom`. An edge that cuts
 * nothing is where the user wants it, and one that cuts the text was drawn a little short; only what
 * the Book prints elsewhere tells of more: a stat the statblock's kin nearly always hold, still ahead.
 * `parted`: the box is one of several the user drew over the statblock, so more text is a further one's.
 */
export function endRow(book: BoxBook, column: BoxColumn, name: BookLine | undefined, start: number, top: number, bottom: number, parted: boolean): number {
  const { rows, to } = column;
  const kept = clean(rows, bottom);
  if (parted && kept) return sentenceEnd(rows, to);
  const hard = hardEnd(book, column, name, start);
  if (hard <= to) return Math.max(start, hard);
  // Past the user's edge a heading set as the name is another's, whatever stands under it.
  const named = rows.findIndex((row, at) => at > to && at <= hard && setAsName(book, name, first(row)));
  const stop = named < 0 ? hard : named - 1;
  if (!parted && fillsBox(book, rows, start) && lastInBox(rows, start) > to) return Math.min(stop, lastInBox(rows, start));
  const cut = footCut(book, column, start, top, bottom);
  if (cut !== null) return cut;
  const seen = new Set(rows.slice(start, to + 1).flatMap((row) => row.lines.map(styleOf)));
  const kin = kinOf(book, name);
  const held = new Set(rows.slice(start, to + 1).flatMap((row) => labelsOf(book, row)));
  const opening = new Set(rows.slice(start, to + 1).filter((row) => labelled(book, row)).slice(0, OPENING).flatMap((row) => labelsOf(book, row)));
  const again = (row: TextRow): boolean => labelsOf(book, row).some((label) => opening.has(label));
  const lacked = (row: TextRow): boolean => labelsOf(book, row).some((label) => kin.typical.has(label) && !held.has(label));
  let end = to;
  let led = false;
  for (let at = to + 1; at <= stop; at++) {
    const row = rows[at];
    if (!row) break;
    const near = !kept && row.box[3] <= bottom + Math.max(SHORT_BY * (bottom - top), row.box[3] - row.box[1]);
    const next = rows.slice(at, Math.min(stop + 1, at + AHEAD));
    const other = next.findIndex(again);
    const more = !parted && (other < 0 ? next : next.slice(0, other)).some(lacked);
    if (sentenceOn(rows, at)) {
      end = at;
      continue;
    }
    if (!near && !more && !led) break;
    const holds = labelled(book, row);
    const repeat = holds ? beforeRepeat(book, rows, start, at) : null;
    if (repeat !== null) {
      end = Math.max(to, Math.min(end, repeat));
      break;
    }
    const known = row.lines.some((line) => seen.has(styleOf(line)));
    const ended = endsSentence(rows[at - 1]?.lines[0]?.text ?? '');
    const tight = gapOver(rows, at) <= PARAGRAPH;
    const ours = gapOver(rows, at) <= KIN_GAP && row.lines.some((line) => (tight ? kin.styles : kin.afterGap).has(styleOf(line)));
    if (!(holds || ours || (tight && (ended ? known : known || sameParagraph(rows, at)))) && !more) break;
    end = at;
    led ||= !parted && lacked(row);
    for (const label of labelsOf(book, row)) held.add(label);
  }
  // Nothing ends with a heading: one the rows went on to heads what follows.
  while (end > to && headsNext(book, rows, end)) end--;
  return end;
}
