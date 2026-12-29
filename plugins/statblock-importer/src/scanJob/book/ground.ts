import { overlapArea, rectArea, rectWidth, type Rect } from '../../geometry/rect';
import type { BoxedStatblock } from '../../textReader/teach/boxes/boxTypes';
import { statblockOverlap } from '../../textReader/teach/boxes/recordParts';
import type { DraftStatblock } from './bookDraft';

/**
 * The ground a statblock stands on, its frame on the book's pages, and when two frames are of one statblock: a box
 * drawn on ground a statblock covers takes that one over, and a reading laid over the draft finds its statblocks again
 * by it. Pure.
 */

/** Two frames that share this much of the smaller one's ground stand on the same ground; of the ground of both, they are one frame. */
const SAME_GROUND = 0.5;
/** A frame lies inside another where this much of it does. */
const INSIDE = 0.8;
/** What is left of a frame beside a statblock inside it holds another where it is at least this much of the ground. */
const ANOTHER = 0.25;
/** The points of height a statblock takes at the least: a name and a few lines. */
const ROOM = 60;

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

const areaOf = ({ parts }: BoxedStatblock): number => parts.reduce((sum, part) => sum + rectArea(part.rect), 0);

function sharedArea(a: BoxedStatblock, b: BoxedStatblock): number {
  let shared = 0;
  for (const one of a.parts) for (const other of b.parts) if (one.page === other.page) shared += overlapArea(one.rect, other.rect);
  return shared;
}

export function sameFrame(a: BoxedStatblock, b: BoxedStatblock): boolean {
  return statblockOverlap(a, b) >= SAME_GROUND;
}

export function sameGround(a: BoxedStatblock, b: BoxedStatblock): boolean {
  const shared = sharedArea(a, b);
  return shared > 0 && shared >= SAME_GROUND * Math.min(areaOf(a), areaOf(b));
}

/** One of the two reaches across at least `SAME_GROUND` of the narrower one's width. */
function inOneColumn(a: Rect, b: Rect): boolean {
  return Math.min(a[2], b[2]) - Math.max(a[0], b[0]) >= SAME_GROUND * Math.min(rectWidth(a), rectWidth(b));
}

/**
 * The two frames start at the same place, as a user draws one: in one column, less than `ROOM` apart, where no other
 * statblock fits between.
 */
export function startTogether(a: BoxedStatblock, b: BoxedStatblock): boolean {
  const [one, other] = [a.parts[0], b.parts[0]];
  return one !== undefined && other !== undefined && one.page === other.page && inOneColumn(one.rect, other.rect) && Math.abs(one.rect[1] - other.rect[1]) < ROOM;
}

/**
 * `was` ran on over another statblock, which `now` frames: `now` lies inside it, starts elsewhere, and leaves room for the
 * creature whose name stands at the start of `was`.
 */
export function ranOver(was: BoxedStatblock, now: BoxedStatblock): boolean {
  const shared = sharedArea(was, now);
  return shared >= INSIDE * areaOf(now) && shared <= (1 - ANOTHER) * areaOf(was) && !startTogether(was, now);
}

/**
 * `over` comes from elsewhere and runs on into the statblock at `under`: that one starts inside it, `ROOM` or more below
 * where a part of it does, so another creature's name can stand there.
 */
export function runsInto(over: BoxedStatblock, under: BoxedStatblock): boolean {
  const start = under.parts[0];
  if (!start || startTogether(over, under)) return false;
  return over.parts.some(({ page, rect }) => page === start.page && inOneColumn(rect, start.rect) && rect[1] < start.rect[1] && start.rect[1] < rect[3]);
}

/** `now` frames the statblock that stood as `was`: they stand on the same ground, and `now` is none `was` only ran on over. */
export function frames(now: BoxedStatblock, was: BoxedStatblock): boolean {
  return sameGround(now, was) && !ranOver(was, now);
}

/** The statblock a teaching's frame names: on its first page, sharing the most ground, and at least `SAME_GROUND` of both. */
export function statblockAt<T extends DraftStatblock>(statblocks: readonly T[], frame: BoxedStatblock): T | null {
  const page = frame.parts[0]?.page;
  let best: T | null = null;
  let most = SAME_GROUND;
  for (const statblock of statblocks) {
    const ground = statblock.page === page ? statblockOverlap(boxesOf(statblock), frame) : 0;
    if (ground >= most) [best, most] = [statblock, ground];
  }
  return best;
}
