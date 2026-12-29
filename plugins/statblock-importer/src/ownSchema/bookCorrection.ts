import type { PrintedPlace, SchemaCorrection } from '../bookSchema/schemaTypes';
import type { BoxedStatblock } from '../textReader/teach/boxes/boxTypes';
import { sameFrame } from '../scanJob/book/ground';
import { overlapArea, rectArea, type Rect } from '../geometry/rect';

/** What the user said of words on the page, on the statblock they said it of; the statblocks set alike follow it. */
export interface BookCorrection {
  readonly statblock: BoxedStatblock;
  readonly correction: SchemaCorrection;
}

const covered = (a: readonly Rect[], b: readonly Rect[]): number => a.reduce((sum, one) => sum + b.reduce((own, other) => own + overlapArea(one, other), 0), 0);
const areaOf = (rects: readonly Rect[]): number => rects.reduce((sum, rect) => sum + rectArea(rect), 0);

/** The two places are mostly the same words. A stretch as printed holds others that were said of its words, and so stands beside them unless it is as small. */
function samePlace(a: PrintedPlace, b: PrintedPlace, stretch: boolean): boolean {
  const least = stretch ? 0.8 * Math.max(areaOf(a.rects), areaOf(b.rects)) : 0.5 * Math.min(areaOf(a.rects), areaOf(b.rects));
  return a.page === b.page && covered(a.rects, b.rects) >= least;
}

/** `now` takes the place of `before`: the Book's word on that role, that statblock's name, or those words. */
function replaces(now: BookCorrection, before: BookCorrection): boolean {
  const [a, b] = [now.correction, before.correction];
  if (a.kind === 'role' || b.kind === 'role') return a.kind === 'role' && b.kind === 'role' && a.role === b.role;
  if (!sameFrame(now.statblock, before.statblock)) return false;
  if (a.kind === 'typed' || b.kind === 'typed') return a.kind === 'typed' && b.kind === 'typed' && a.property === b.property;
  return (a.kind === 'name' && b.kind === 'name') || samePlace(a.at, b.at, a.kind === 'printed' || b.kind === 'printed');
}

export const withCorrectionIn = (corrections: readonly BookCorrection[], now: BookCorrection): BookCorrection[] => [...corrections.filter((each) => !replaces(now, each)), now];
