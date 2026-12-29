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
/** A side cuts a line that goes on this far (pt) on both sides of it. */
const CUT = 3;

/** The box drawn, each side that cuts nothing left where it is and the others moved to the ink of the rows from `start` to `end`. */
function framed(column: BoxColumn, drawn: BoxPart, start: number, end: number): BoxPart | null {
  const { rows, from, to } = column;
  const boxes = rows.slice(start, end + 1).flatMap((row) => row.lines.map((line) => line.bbox));
  const ink: Rect | null = unionAll(boxes);
  if (!ink) return null;
  const [x0, y0, x1, y1] = drawn.rect;
  const most = WIDEN * (x1 - x0);
  const cuts = (side: number): boolean => boxes.some((box) => box[0] < side - CUT && box[2] > side + CUT);
  const left = cuts(x0) || ink[0] < x0 ? Math.min(...boxes.map((box) => (box[0] < x0 - most ? x0 : box[0] - ROOM))) : x0;
  const right = cuts(x1) || ink[2] > x1 ? Math.max(...boxes.map((box) => (box[2] > x1 + most ? x1 : box[2] + ROOM))) : x1;
  const top = start === from && ink[1] >= y0 - ROOM ? y0 : ink[1] - ROOM;
  const bottom = end === to && ink[3] <= y1 + ROOM ? y1 : ink[3] + ROOM;
  return { page: column.page, rect: [left, top, right, bottom] };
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
  let end = endRow(book, column, rows[start]?.lines[0], start, top, bottom, false);
  const frames = [framed(column, part, start, end) ?? part];
  const rowsAbove = Math.min(end - start + 1, ROWS_BOXED);
  while (end < to && startsAnother(book, column, rows[start]?.lines[0], start, end + 1)) {
    start = end + 1;
    end = endRow(book, column, rows[start]?.lines[0], start, rows[start]?.box[1] ?? top, bottom, false);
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
    return framed(column, part, start, endRow(book, column, name, start, top, bottom, true)) ?? part;
  });
  return [{ parts: parts.map(kept) }];
}

/** `part` round the ink of its free lines where it also covers lines another statblock holds. */
function clearOf(book: BoxBook, part: BoxPart, free: Free): BoxPart {
  const held = pageLines(book.lines, part.page).filter((line) => line.text.trim() && inside(line, part));
  const own = unionAll(held.filter(free).map((line) => line.bbox));
  return held.every(free) || !own ? part : { page: part.page, rect: [own[0] - ROOM, own[1] - ROOM, own[2] + ROOM, own[3] + ROOM] };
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
    const own = framesOf(book, drawn, free).map((frame) => ({ parts: frame.parts.map((part) => clearOf(book, part, free)) }));
    // Framed onto an earlier statblock's ground it would take that one's place: the box then stands as drawn.
    const clear = own.every((frame) => !others.some((other) => sameGround(other, frame)));
    frames.push(...(clear ? own : [drawn]).map((frame) => ({ ...frame, box })));
  });
  return frames;
}
