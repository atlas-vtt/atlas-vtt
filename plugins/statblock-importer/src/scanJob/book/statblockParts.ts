import type { Rect } from '../../geometry/rect';
import type { Crop, DraftStatblock } from './bookDraft';

/**
 * The parts a statblock is set in, as its pages show them: its box, the frame it runs on in on that
 * page and the parts further on, in reading order, each numbered from 1 where there is more than one.
 * Pure.
 */

export interface NumberedPart extends Crop {
  /** From 1, in reading order; `null` for a statblock set in one part. */
  readonly number: number | null;
}

export interface StatblockPart extends NumberedPart {
  readonly statblock: DraftStatblock;
  /** Its box, which carries its tick, doubts and art; the rest show only where it goes on. */
  readonly main: boolean;
}

/** `parts` numbered where there is more than one. */
export function numbered(parts: readonly Crop[]): NumberedPart[] {
  return parts.map((part, at) => ({ page: part.page, rect: part.rect, number: parts.length > 1 ? at + 1 : null }));
}

function partsOf(statblock: DraftStatblock): Crop[] {
  const frame: Crop[] = statblock.continuation ? [{ page: statblock.page, rect: statblock.continuation }] : [];
  return [{ page: statblock.page, rect: statblock.rect }, ...frame, ...(statblock.furtherParts ?? [])];
}

/** Every part of `statblocks` on `page`. */
export function partsOn(statblocks: readonly DraftStatblock[], page: number): StatblockPart[] {
  return statblocks.flatMap((statblock) => numbered(partsOf(statblock)).flatMap((part, at) => (part.page === page ? [{ ...part, statblock, main: at === 0 }] : [])));
}

export function sameRect(a: Rect, b: Rect): boolean {
  return a.every((side, at) => side === b[at]);
}
