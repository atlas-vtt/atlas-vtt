import type { OfferedPart } from '../../textReader/teach/boxes/boxTypes';
import { sameGround } from '../../textReader/teach/boxes/recordParts';
import type { DraftStatblock } from './bookDraft';
import { boxesOf } from './ground';

/** The places a statblock the user boxed is offered to go on at, but those another statblock of the book stands on. Pure. */
export function offersOf(statblock: DraftStatblock, all: readonly DraftStatblock[]): readonly OfferedPart[] {
  return (statblock.offers ?? []).filter((offer) => !all.some((other) => other.id !== statblock.id && sameGround(boxesOf(other), { parts: [offer] })));
}

/** The parts of a statblock once it takes the place it was offered. */
export function partsWith(statblock: DraftStatblock, { before, page, rect }: OfferedPart): ReturnType<typeof boxesOf>['parts'] {
  const { parts } = boxesOf(statblock);
  return before ? [{ page, rect }, ...parts] : [...parts, { page, rect }];
}
