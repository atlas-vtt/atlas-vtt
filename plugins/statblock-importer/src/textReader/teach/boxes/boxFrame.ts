import type { BookLine } from '../../../detect/detectTypes';
import { containsRect, unionAll, type Rect } from '../../../geometry/rect';
import { boxColumn, type BoxColumn } from './boxRows';
import { endRow, furtherStart, startsAnother } from './boxEnd';
import { complete, headOf, runOn } from './boxRunOn';
import { mayName, startRow } from './boxStart';
import { partsOfLines, sameGround } from './recordParts';
import type { BoxBook, BoxedStatblock, BoxPart } from './boxTypes';
import { inside, linesInside } from './boxedRecords';

/**
 * The statblock a user meant by a box drawn in a hurry: the box's sides moved to where the statblock
 * under it starts (`startRow`) and ends (`endRow`) in its column. It is worked out from the box and
 * the Book alone, so nothing taught later moves it, and a box that already holds just the
 * statblock's lines stays as it was drawn, to the point. Pure.
 */

/** Whether a line is still free for a box: no statblock boxed before holds it. */
type Free = (line: BookLine) => boolean;

/** Points of room around the lines, so the box takes in their ink. */
const ROOM = 2;

/** A side moves out to the ink it cuts by at most this share of the box's width; a line that runs further is two columns' read as one. */
const WIDEN = 0.4;

function framed(column: BoxColumn, drawn: BoxPart, start: number, end: number): BoxPart | null {
  const boxes = column.rows.slice(start, end + 1).flatMap((row) => row.lines.map((line) => line.bbox));
  const box: Rect | null = unionAll(boxes);
  if (!box) return null;
  const [x0, , x1] = drawn.rect;
  const most = WIDEN * (x1 - x0);
  const left = Math.min(x1, ...boxes.map((each) => (each[0] < x0 - most ? x0 : each[0] - ROOM)));
  const right = Math.max(x0, ...boxes.map((each) => (each[2] > x1 + most ? x1 : each[2] + ROOM)));
  return { page: column.page, rect: [left, box[1] - ROOM, right, box[3] + ROOM] };
}

const pages = new WeakMap<readonly BookLine[], ReadonlyMap<number, readonly BookLine[]>>();

function pageLines(lines: readonly BookLine[], page: number): readonly BookLine[] {
  let known = pages.get(lines);
  if (!known) {
    const made = new Map<number, BookLine[]>();
    for (const line of lines) {
      const own = made.get(line.page);
      if (own) own.push(line);
      else made.set(line.page, [line]);
    }
    known = made;
    pages.set(lines, known);
  }
  return known.get(page) ?? [];
}

/** `frame` as the user drew it, where the part drawn holds just its lines and all their ink. */
function asDrawn(book: BoxBook, drawn: BoxPart, frame: BoxPart): BoxPart {
  if (drawn.page !== frame.page || !containsRect(drawn.rect, frame.rect, ROOM)) return frame;
  const lines = pageLines(book.lines, drawn.page);
  return lines.every((line) => !line.text.trim() || inside(line, drawn) === inside(line, frame)) ? drawn : frame;
}

/** A statblock below the first is one the user boxed too when the box holds this much of it; less is a neighbour's head. */
const BOXED_TOO = 0.7;

/** Rows of a second statblock that tell it was boxed, where the first has as many: a name and a line under it are a neighbour's head. */
const ROWS_BOXED = 5;

/** The statblock under `part`, and those right below it the box holds as well. */
function framesUnder(book: BoxBook, part: BoxPart, free: Free): BoxPart[] {
  const column = boxColumn(pageLines(book.lines, part.page).filter(free), part);
  if (!column) return [part];
  const { rows, to } = column;
  const [, top, , bottom] = part.rect;
  let start = startRow(book, column, top, bottom);
  let end = endRow(book, column, rows[start]?.lines[0], start, top, bottom);
  const frames = [framed(column, part, start, end) ?? part];
  const rowsAbove = Math.min(end - start + 1, ROWS_BOXED);
  while (end < to && startsAnother(book, column, rows[start]?.lines[0], start, end + 1)) {
    start = end + 1;
    end = endRow(book, column, rows[start]?.lines[0], start, rows[start]?.box[1] ?? top, bottom);
    const below = framed(column, part, start, end);
    if (!below || end - start + 1 < BOXED_TOO * rowsAbove || Math.min(bottom, below.rect[3]) - below.rect[1] < BOXED_TOO * (below.rect[3] - below.rect[1])) break;
    frames.push(below);
  }
  return frames;
}

/** The statblock in `part`, with the name or the stats it has elsewhere where the part lacks them (`headOf`, `runOn`). */
function completed(book: BoxBook, part: BoxPart, free: Free): BoxedStatblock {
  const own = linesInside(pageLines(book.lines, part.page), { parts: [part] }).filter(free);
  const head = headOf(book, own);
  const name = [...head, ...own].find((line) => mayName(book, line));
  const more = name && !complete(book, name, [...head, ...own]) ? runOn(book, name, [...head, ...own]) : [];
  const beyond = [...head, ...more];
  return { parts: beyond.length > 0 && beyond.every(free) ? partsOfLines([...head, ...own, ...more]) : [part] };
}

/** A box drawn too far takes in at most this share of its stat lines from a neighbour. */
const NEIGHBOURS = 0.3;

/** The frames leave out more of the stats the user boxed than a neighbour's head or foot holds: they are cut wrong. */
function losesStats(book: BoxBook, drawn: BoxedStatblock, frames: readonly BoxedStatblock[]): boolean {
  const lines = drawn.parts.flatMap((part) => pageLines(book.lines, part.page));
  const stats = linesInside(lines, drawn).filter((line) => (book.labels[line.index] ?? []).length > 0);
  const kept = new Set(frames.flatMap((frame) => linesInside(lines, frame)));
  return stats.filter((line) => !kept.has(line)).length > Math.max(1, NEIGHBOURS * stats.length);
}

/** The statblocks under a drawn box, in reading order: more than one where it holds several whole. */
export function framesOf(book: BoxBook, drawn: BoxedStatblock, free: Free = () => true): BoxedStatblock[] {
  const [only] = drawn.parts;
  const kept = (part: BoxPart): BoxPart => drawn.parts.reduce((frame, own) => asDrawn(book, own, frame), part);
  if (only && drawn.parts.length === 1) {
    const frames = framesUnder(book, only, free).map((part) => completed(book, part, free)).map(({ parts }) => ({ parts: parts.map(kept) }));
    return losesStats(book, drawn, frames) ? [drawn] : frames;
  }
  let name: BookLine | undefined;
  const parts = drawn.parts.map((part, at): BoxPart => {
    const column = boxColumn(pageLines(book.lines, part.page).filter(free), part);
    if (!column) return part;
    const [, top, , bottom] = part.rect;
    const start = at === 0 ? startRow(book, column, top, bottom) : furtherStart(book, column, top, bottom);
    if (at === 0) name = column.rows[start]?.lines[0];
    return framed(column, part, start, endRow(book, column, name, start, top, bottom)) ?? part;
  });
  return [{ parts: parts.map(kept) }];
}

/** A statblock the user boxed, framed, and which of their boxes it came from. */
export interface FramedBox extends BoxedStatblock {
  readonly box: number;
}

/**
 * Every box the user drew, framed in the order drawn. A box takes no line a statblock boxed before it
 * holds, so a later one never moves an earlier one; only one drawn over most of the same ground is the
 * earlier statblock drawn anew, and is framed as if that had not been there.
 */
export function framesOfBoxes(book: BoxBook, boxes: readonly BoxedStatblock[]): FramedBox[] {
  const frames: FramedBox[] = [];
  boxes.forEach((drawn, box) => {
    const others = frames.filter((frame) => !sameGround(frame, drawn));
    const free: Free = (line) => !others.some((frame) => frame.parts.some((part) => inside(line, part)));
    const own = framesOf(book, drawn, free);
    // Framed onto an earlier statblock's ground it would take that one's place: the box then stands as drawn.
    const clear = own.every((frame) => !others.some((other) => sameGround(other, frame)));
    frames.push(...(clear ? own : [drawn]).map((frame) => ({ ...frame, box })));
  });
  return frames;
}
