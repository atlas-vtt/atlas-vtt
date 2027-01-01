import type { BookLine } from '../../src/detect/detectTypes';
import { overlapArea, rectArea, unionRect, type Rect } from '../../src/geometry/rect';
import type { BoxedStatblock, BoxPart } from '../../src/textReader/teach/boxes/boxTypes';
import { inside } from '../../src/textReader/teach/boxes/boxedRecords';
import { matchFrames } from './unknownMatch';
import { seeded } from './boxUser';
import type { UnknownStatblock } from './unknownTruth';

/**
 * The boxes a hurried user draws instead of the right one, and whether a reading still frames the
 * statblock they meant. Each statblock of a truth gives one box of each kind it can be drawn wrong
 * in: its sides off by a share of its size, the whole box shifted, the line above or below taken in,
 * its top third alone, one box over both its columns, its first or last part forgotten, and one box
 * over it and the statblock right below. `right` is the box drawn well, which nothing may make worse.
 * Every random choice comes from `SLOPPY_SEED`, the book and the statblock, so the boxes never change.
 */

export const SLOPPY_SEED = 'sloppy-2026-12-29';
export const SLOPPY_KINDS = ['right', 'off-5', 'off-10', 'off-20', 'shifted', 'line-above', 'line-below', 'top-third', 'across', 'end-missing', 'start-missing', 'two'] as const;
export type SloppyKind = (typeof SLOPPY_KINDS)[number];

export interface SloppyBox {
  readonly kind: SloppyKind;
  readonly box: BoxedStatblock;
  /** The statblocks it means, as indices into the truth: one, two for `two`. */
  readonly means: readonly number[];
}

/** Points of room a user leaves around the ink. */
const USER_ROOM = 4;
/** A line or a statblock this near (pt) is taken in by a box drawn too far. */
const NEAR = 40;
const SHIFT = 0.1;
/** A box over the top third still holds the name and a line under it. */
const LEAST_TOP = 26;

function drawn(parts: readonly BoxPart[]): BoxedStatblock {
  return { parts: parts.map(({ page, rect: [x0, y0, x1, y1] }) => ({ page, rect: [x0 - USER_ROOM, y0 - USER_ROOM, x1 + USER_ROOM, y1 + USER_ROOM] })) };
}

function sameColumn(a: Rect, b: Rect): boolean {
  return Math.min(a[2], b[2]) - Math.max(a[0], b[0]) >= 0.5 * Math.min(a[2] - a[0], b[2] - b[0]);
}

function owns(truth: UnknownStatblock, line: BookLine): boolean {
  return [...truth.parts, ...truth.extras].some((part) => part.page === line.page && overlapArea(part.rect, line.bbox) > 0.3 * rectArea(line.bbox));
}

function offBy(parts: readonly BoxPart[], share: number, random: () => number): BoxedStatblock {
  const side = (at: number, size: number): number => at + (random() < 0.5 ? -1 : 1) * share * size;
  return drawn(parts.map(({ page, rect: [x0, y0, x1, y1] }) => ({ page, rect: [side(x0, x1 - x0), side(y0, y1 - y0), side(x1, x1 - x0), side(y1, y1 - y0)] })));
}

/** The nearest line over (`up`) or under `part` in its column that is not the statblock's own. */
function neighbourLine(lines: readonly BookLine[], truth: UnknownStatblock, part: BoxPart, up: boolean): BookLine | null {
  const gap = (line: BookLine): number => (up ? part.rect[1] - line.bbox[3] : line.bbox[1] - part.rect[3]);
  const near = lines.filter((line) => line.page === part.page && line.text.trim() && sameColumn(line.bbox, part.rect) && gap(line) > -4 && gap(line) <= NEAR && !owns(truth, line));
  return near.reduce<BookLine | null>((best, line) => (!best || gap(line) < gap(best) ? line : best), null);
}

function perPage(parts: readonly BoxPart[]): BoxPart[] {
  const pages = new Map<number, Rect>();
  for (const { page, rect } of parts) pages.set(page, pages.has(page) ? unionRect(pages.get(page) ?? rect, rect) : rect);
  return [...pages].map(([page, rect]) => ({ page, rect }));
}

/** The statblock set right below `at` in its column, where both are one box each. */
function rightBelow(truths: readonly UnknownStatblock[], at: number): number {
  const own = truths[at]?.parts;
  const mine = own?.[0];
  if (!mine || own.length > 1) return -1;
  return truths.findIndex(({ parts: [part, more] }) => part !== undefined && !more && part.page === mine.page && sameColumn(part.rect, mine.rect) && part.rect[1] - mine.rect[3] > -4 && part.rect[1] - mine.rect[3] <= NEAR);
}

function firstOf(parts: readonly BoxPart[], change: (rect: Rect) => Rect): BoxPart[] {
  return parts.map((part, at) => (at === 0 ? { ...part, rect: change(part.rect) } : part));
}

/** The wrong boxes for every statblock of `truths` a user wants, in the truth's order. */
export function sloppyBoxes(book: string, lines: readonly BookLine[], truths: readonly UnknownStatblock[]): SloppyBox[] {
  return truths.flatMap((truth, at): SloppyBox[] => {
    const { parts } = truth;
    const first = parts[0];
    const last = parts[parts.length - 1];
    if (truth.optional !== null || !first || !last) return [];
    const random = seeded(`${SLOPPY_SEED}:${book}:${truth.id}`);
    const of = (kind: SloppyKind, box: BoxedStatblock, means: readonly number[] = [at]): SloppyBox => ({ kind, box, means });
    const out = [of('right', drawn(parts)), of('off-5', offBy(parts, 0.05, random)), of('off-10', offBy(parts, 0.1, random)), of('off-20', offBy(parts, 0.2, random))];
    const [dx, dy] = [random() < 0.5 ? -SHIFT : SHIFT, random() < 0.5 ? -SHIFT : SHIFT];
    out.push(of('shifted', drawn(parts.map(({ page, rect: [x0, y0, x1, y1] }) => ({ page, rect: [x0 + dx * (x1 - x0), y0 + dy * (y1 - y0), x1 + dx * (x1 - x0), y1 + dy * (y1 - y0)] })))));
    const above = neighbourLine(lines, truth, first, true);
    if (above) out.push(of('line-above', drawn(firstOf(parts, (rect) => [rect[0], Math.min(rect[1], above.bbox[1]), rect[2], rect[3]]))));
    const below = neighbourLine(lines, truth, last, false);
    if (below) out.push(of('line-below', drawn(parts.map((part) => (part === last ? { ...part, rect: [part.rect[0], part.rect[1], part.rect[2], Math.max(part.rect[3], below.bbox[3])] } : part)))));
    const [x0, y0, x1, y1] = first.rect;
    out.push(of('top-third', drawn([{ page: first.page, rect: [x0, y0, x1, Math.min(y1, y0 + Math.max(LEAST_TOP, (y1 - y0) / 3))] }])));
    if (parts.length > 1) {
      const whole = perPage(parts);
      if (whole.length < parts.length) out.push(of('across', drawn(whole)));
      out.push(of('end-missing', drawn(parts.slice(0, -1))), of('start-missing', drawn(parts.slice(1))));
    }
    const next = rightBelow(truths, at);
    const other = truths[next];
    if (other?.optional === null) out.push(of('two', drawn(perPage([...parts, ...other.parts])), [at, next]));
    return out;
  });
}

export interface SloppyResult {
  /** Every statblock meant is framed whole with no stray part, once. */
  readonly whole: boolean;
  /** …and its frame holds every line of its parts and no line that is not its own. */
  readonly exact: boolean;
}

/** A second frame on this much of a statblock's ground is a duplicate. */
const TWICE = 0.5;

function exactly(lines: readonly BookLine[], truth: UnknownStatblock, frame: BoxedStatblock): boolean {
  const pages = new Set([...frame.parts, ...truth.parts].map((part) => part.page));
  return lines.every((line) => {
    if (!pages.has(line.page) || !line.text.trim()) return true;
    const framed = frame.parts.some((part) => inside(line, part));
    if (truth.parts.some((part) => inside(line, part))) return framed;
    return !framed || owns(truth, line);
  });
}

/** How `frames`, everything a reading found, frame the statblocks `sloppy` means. */
export function judgeSloppy(sloppy: SloppyBox, frames: readonly BoxedStatblock[], lines: readonly BookLine[], truths: readonly UnknownStatblock[]): SloppyResult {
  const { found, whole } = matchFrames(frames, truths, () => true);
  const each = sloppy.means.map((at): SloppyResult => {
    const truth = truths[at];
    const frame = frames[found.get(at) ?? -1];
    if (!truth || !frame || !whole.has(at)) return { whole: false, exact: false };
    const ground = truth.parts.reduce((sum, part) => sum + rectArea(part.rect), 0);
    const covering = frames.filter((other) => truth.parts.reduce((sum, part) => sum + other.parts.reduce((own, box) => own + (box.page === part.page ? overlapArea(box.rect, part.rect) : 0), 0), 0) >= TWICE * ground);
    return covering.length > 1 ? { whole: false, exact: false } : { whole: true, exact: exactly(lines, truth, frame) };
  });
  return { whole: each.every((result) => result.whole), exact: each.every((result) => result.exact) };
}
