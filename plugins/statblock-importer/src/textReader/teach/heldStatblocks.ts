import type { ReadStatblock } from '../../scanJob/scanJobTypes';
import type { BoxedStatblock, Candidate } from './boxes/boxTypes';

/** The draft's statblock a candidate is read of: the one the box it starts is of. A box drawn over several is of the first of them, and the others stand beside it. */
export const boxedId = ({ box, beside }: Candidate, boxes: readonly BoxedStatblock[]): string | undefined => (box === undefined || beside ? undefined : boxes[box]?.id);

/** The statblocks read (`read`, one per candidate, in their order), each that was read in a box of the user's named by the statblock which has that box. Pure. */
export function withHeldBoxes(read: readonly ReadStatblock[], candidates: readonly Candidate[], boxes: readonly BoxedStatblock[]): ReadStatblock[] {
  return read.map((statblock, at) => {
    const of = candidates[at] && boxedId(candidates[at], boxes);
    return of === undefined ? statblock : { ...statblock, of };
  });
}
