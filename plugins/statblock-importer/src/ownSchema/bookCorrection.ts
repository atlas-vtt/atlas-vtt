import { isAlone } from '../bookSchema/corrections/stretchedBlocks';
import type { PrintedPlace, SchemaCorrection } from '../bookSchema/schemaTypes';
import type { BoxedStatblock } from '../textReader/teach/boxes/boxTypes';
import { sameStatblock } from '../scanJob/book/ground';
import { overlapArea, rectArea, type Rect } from '../geometry/rect';

/** What a user says of words on the page: a value typed is an edit of its statblock instead, and teaches nothing. */
export type Said = SchemaCorrection;

/** What the user said of words on the page, on the statblock they said it of; the statblocks set alike follow it. */
export interface BookCorrection {
  readonly statblock: BoxedStatblock;
  readonly correction: Said;
}

const covered = (a: readonly Rect[], b: readonly Rect[]): number => a.reduce((sum, one) => sum + b.reduce((own, other) => own + overlapArea(one, other), 0), 0);
const areaOf = (rects: readonly Rect[]): number => rects.reduce((sum, rect) => sum + rectArea(rect), 0);

/** The two places are mostly the same words. A stretch as printed holds others that were said of its words, and so stands beside them unless it is as small. */
function samePlace(a: PrintedPlace, b: PrintedPlace, stretch: boolean): boolean {
  const least = stretch ? 0.8 * Math.max(areaOf(a.rects), areaOf(b.rects)) : 0.5 * Math.min(areaOf(a.rects), areaOf(b.rects));
  return a.page === b.page && covered(a.rects, b.rects) >= least;
}

/**
 * `now` takes the place of `before`: what was said of that statblock's role or name, or of those words. That the Book
 * prints none of a role is said of the whole Book: it and any word on where the role stands take each other back.
 */
function replaces(now: BookCorrection, before: BookCorrection): boolean {
  const [a, b] = [now.correction, before.correction];
  const here = sameStatblock(now.statblock, before.statblock);
  if (a.kind === 'role' || b.kind === 'role') return a.kind === 'role' && b.kind === 'role' && a.role === b.role && (here || a.at === null || b.at === null);
  // What is said of one statblock alone takes nothing back that was said of the others too.
  if (!here || (isAlone(a.kind) && !isAlone(b.kind))) return false;
  return (a.kind === 'name' && b.kind === 'name') || samePlace(a.at, b.at, a.kind === 'printed' || b.kind === 'printed');
}

/** The same was said of the same statblocks, however those are framed. */
export function saidAlike(a: readonly BookCorrection[], b: readonly BookCorrection[]): boolean {
  const words = (all: readonly BookCorrection[]): string => JSON.stringify(all.map(({ statblock, correction }) => [statblock.id ?? statblock.parts, correction]));
  return a === b || words(a) === words(b);
}

export const withCorrectionIn = (corrections: readonly BookCorrection[], now: BookCorrection): BookCorrection[] => [...corrections.filter((each) => !replaces(now, each)), now];
