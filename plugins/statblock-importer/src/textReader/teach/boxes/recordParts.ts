import type { BookLine, StatRecord } from '../../../detect/detectTypes';
import { overlapArea, rectArea, unionRect, type Rect } from '../../../geometry/rect';
import type { BoxedStatblock, BoxPart } from './boxTypes';

/** Points of room around the lines, so a box takes in their ink, as `recordPlace` frames a record. */
const ROOM = 2;

function grown([x0, y0, x1, y1]: Rect): Rect {
  return [x0 - ROOM, y0 - ROOM, x1 + ROOM, y1 + ROOM];
}

/** The narrower of two lines or boxes overlaps the other by at least this share of its width: they stand in one column. */
const SAME_COLUMN = 0.5;

function sameColumn(a: Rect, b: Rect): boolean {
  return Math.min(a[2], b[2]) - Math.max(a[0], b[0]) >= SAME_COLUMN * Math.min(a[2] - a[0], b[2] - b[0]);
}

/** Parts that stand under each other in one column as one. */
export function joinedParts(parts: readonly BoxPart[]): BoxPart[] {
  const out: { page: number; rect: Rect }[] = [];
  for (const part of parts) {
    const into = out.find((each) => each.page === part.page && sameColumn(each.rect, part.rect));
    if (into) into.rect = unionRect(into.rect, part.rect);
    else out.push({ ...part });
  }
  return out.length === parts.length ? out : joinedParts(out);
}

/** Lines boxed one box per page and column, as a user draws them: a line joins the box of the lines it stands under. */
export function partsOfLines(lines: readonly BookLine[]): BoxPart[] {
  return joinedParts(lines.map((line) => ({ page: line.page, rect: line.bbox }))).map((part) => ({ page: part.page, rect: grown(part.rect) }));
}

/** A detected record as the user would box it: its name and body, across columns and pages as detection followed it. */
export function recordStatblock(lines: readonly BookLine[], record: StatRecord): BoxedStatblock {
  const own = [...record.nameLines, ...record.lines].map((index) => lines[index]).filter((line): line is BookLine => line !== undefined);
  return { parts: partsOfLines(own) };
}

/** How much two statblocks cover the same ground: shared area over the area of both, parts on the same page only. */
export function statblockOverlap(a: BoxedStatblock, b: BoxedStatblock): number {
  let shared = 0;
  for (const one of a.parts) for (const other of b.parts) if (one.page === other.page) shared += overlapArea(one.rect, other.rect);
  const area = (statblock: BoxedStatblock): number => statblock.parts.reduce((sum, part) => sum + rectArea(part.rect), 0);
  const both = area(a) + area(b) - shared;
  return both > 0 ? shared / both : 0;
}

/** Two frames share the ground of one statblock when they share this much of the smaller. */
export const SAME_GROUND = 0.5;

/** Two frames of one statblock: either lies mostly on the other's ground. */
export function sameGround(a: BoxedStatblock, b: BoxedStatblock): boolean {
  const area = (statblock: BoxedStatblock): number => statblock.parts.reduce((sum, part) => sum + rectArea(part.rect), 0);
  const overlap = statblockOverlap(a, b);
  const shared = (overlap * (area(a) + area(b))) / (1 + overlap);
  return shared > 0 && shared >= SAME_GROUND * Math.min(area(a), area(b));
}
