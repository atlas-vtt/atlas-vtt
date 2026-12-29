import { containsPoint, overlapArea, rectArea, rectCentre, type Rect } from '../../geometry/rect';
import type { BoxedStatblock } from '../../textReader/teach/boxes/boxTypes';
import { statblockOverlap } from '../../textReader/teach/boxes/recordParts';
import type { DraftStatblock } from './bookDraft';

/**
 * Where a statblock stands: its frame on the book's pages, and where it starts. The ground tells of no statblock which
 * it is; two that start at the same place are one, since a creature's name stands there. Pure.
 */

/** Two frames that share this much of the ground of both are one frame. */
const SAME_FRAME = 0.5;
/** Two starts this far apart (pt) are one: the height of a line. */
const LINE = 12;
/** A box drawn in a hurry starts this far from the statblock it frames: no other fits between, whose name and first lines take as much. */
export const ROOM = 60;
/** A frame starts this far inside its corner. */
const INSET = 4;

/** A draft statblock's frame as the teaching names statblocks: its box, the frame it runs on in, and its further parts. */
export function boxesOf(statblock: Pick<DraftStatblock, 'page' | 'rect' | 'continuation' | 'furtherParts'>): BoxedStatblock {
  const frame = statblock.continuation ? [{ page: statblock.page, rect: statblock.continuation }] : [];
  return { parts: [{ page: statblock.page, rect: statblock.rect }, ...frame, ...(statblock.furtherParts ?? [])] };
}

/** The frame `parts` name, as a draft statblock holds it: the first is its box, a second on that page the frame it runs on in, and the rest go on beyond them. */
export function framed({ parts }: BoxedStatblock): Pick<DraftStatblock, 'page' | 'rect' | 'continuation' | 'furtherParts'> | null {
  const [first, ...rest] = parts;
  if (!first) return null;
  const frame = rest[0]?.page === first.page ? rest[0] : null;
  const further = rest.filter((part) => part !== frame).map(({ page, rect }) => ({ page, rect }));
  return { page: first.page, rect: first.rect, ...(frame ? { continuation: frame.rect } : {}), ...(further.length > 0 ? { furtherParts: further } : {}) };
}

/** `a` and `b` name the same rectangles. */
export function sameParts(a: BoxedStatblock, b: BoxedStatblock): boolean {
  return a.parts.length === b.parts.length && a.parts.every((part, at) => {
    const other = b.parts[at];
    return other?.page === part.page && part.rect.every((side, index) => other.rect[index] === side);
  });
}

export function sameFrame(a: BoxedStatblock, b: BoxedStatblock): boolean {
  return statblockOverlap(a, b) >= SAME_FRAME;
}

const areaOf = ({ parts }: BoxedStatblock): number => parts.reduce((sum, part) => sum + rectArea(part.rect), 0);

/** One of the two lies mostly on the other's ground. */
export function sameGround(a: BoxedStatblock, b: BoxedStatblock): boolean {
  let shared = 0;
  for (const one of a.parts) for (const other of b.parts) if (one.page === other.page) shared += overlapArea(one.rect, other.rect);
  return shared > 0 && shared >= SAME_FRAME * Math.min(areaOf(a), areaOf(b));
}

/** Where a statblock or a box starts: the corner of its first frame, and the line its name stands on, `null` where that is not known. */
export interface Start {
  readonly page: number;
  readonly rect: Rect;
  readonly name: Rect | null;
}

export const startOf = ({ page, rect, regions }: Pick<DraftStatblock, 'page' | 'rect' | 'regions'>): Start => ({ page, rect, name: regions?.name?.[0] ?? null });

function sameLine(a: Rect, b: Rect): boolean {
  const across = (one: Rect, other: Rect): boolean => rectCentre(one)[1] > other[1] && rectCentre(one)[1] < other[3];
  return a[0] < b[2] && b[0] < a[2] && (across(a, b) || across(b, a));
}

/** The two are of one creature: their names stand on one line, or their frames start less than `apart` from each other. */
export function startTogether(a: Start, b: Start, apart = LINE): boolean {
  if (a.page !== b.page) return false;
  if (a.name && b.name && sameLine(a.name, b.name)) return true;
  return Math.abs(a.rect[0] - b.rect[0]) < ROOM && Math.abs(a.rect[1] - b.rect[1]) < apart;
}

/** What starts there starts inside `frame`. */
export function startsIn({ page, rect, name }: Start, { parts }: BoxedStatblock): boolean {
  const [x, y] = name ? rectCentre(name) : [rect[0] + INSET, rect[1] + INSET];
  return parts.some((part) => part.page === page && containsPoint(part.rect, x, y));
}

/** The statblock a teaching's frame names: on its first page, sharing the most ground, and at least `SAME_FRAME` of both. */
export function statblockAt<T extends DraftStatblock>(statblocks: readonly T[], frame: BoxedStatblock): T | null {
  const page = frame.parts[0]?.page;
  let best: T | null = null;
  let most = SAME_FRAME;
  for (const statblock of statblocks) {
    const ground = statblock.page === page ? statblockOverlap(boxesOf(statblock), frame) : 0;
    if (ground >= most) [best, most] = [statblock, ground];
  }
  return best;
}
