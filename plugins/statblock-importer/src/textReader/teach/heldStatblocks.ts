import type { ReadStatblock } from '../../scanJob/scanJobTypes';
import { framed, sameParts } from '../../scanJob/book/ground';
import type { BoxedStatblock, Candidate } from './boxes/boxTypes';

/** A statblock the draft keeps whatever is read, as the user worked on it: its id and its frame. */
export interface HeldStatblock {
  readonly id: string;
  readonly frame: BoxedStatblock;
}

/**
 * The statblocks read (`read`, one per candidate, in their order), each that was read in a box of the user's named by
 * the statblock which has that box, whose frame stays as drawn. A box drawn over several holds the first of them, in
 * that one's frame, and the others stand beside it. Pure.
 */
export function withHeldBoxes(read: readonly ReadStatblock[], candidates: readonly Candidate[], boxes: readonly BoxedStatblock[], held: readonly HeldStatblock[]): ReadStatblock[] {
  return read.map((statblock, at) => {
    const box = candidates[at]?.box;
    const drawn = box === undefined ? undefined : boxes[box];
    const own = drawn && held.find(({ frame }) => sameParts(frame, drawn));
    const alike = candidates.flatMap((candidate, index) => (candidate.box === box ? [index] : []));
    if (!own || alike[0] !== at) return statblock;
    const { continuation: _frame, furtherParts: _further, ...rest } = statblock;
    return alike.length > 1 ? { ...statblock, of: own.id } : { ...rest, of: own.id, ...framed(own.frame) };
  });
}
