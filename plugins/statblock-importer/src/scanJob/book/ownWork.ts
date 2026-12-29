import { statblockOverlap } from '../../textReader/teach/boxes/recordParts';
import type { BoxedStatblock } from '../../textReader/teach/boxes/boxTypes';
import type { BookDraft, DraftStatblock } from './bookDraft';
import { bookIndex, freeId } from './draftOrder';
import { sameValue } from './fieldChanges';
import { boxesOf, framed, frames, ranOver, runsInto, sameGround, startTogether } from './ground';
import { reframedNotes, strayRecord, writtenAt } from './importRecord';

/**
 * What the user made of a book's statblocks, which nothing read later takes away: which of them they worked on, the
 * boxes they drew, and the ones they removed. Pure.
 */

/** The keys of `statblock` whose values the user changed. */
export function edited(statblock: Pick<DraftStatblock, 'read' | 'fields'>): string[] {
  const keys = new Set([...Object.keys(statblock.read), ...Object.keys(statblock.fields)]);
  return [...keys].filter((key) => !sameValue(statblock.fields[key], statblock.read[key]));
}

/** The user worked on the statblock, or an import wrote it. */
export function worked(statblock: DraftStatblock, draft: Pick<BookDraft, 'saved' | 'library'>): boolean {
  const recorded = [...draft.saved, ...draft.library].some((each) => each.of.kind !== 'template' && each.of.id === statblock.id);
  return (recorded && !strayRecord(draft, statblock)) || statblock.boxed === true || statblock.worked === true || statblock.id.startsWith('added-') || statblock.art !== null || statblock.artRemovedInVault === true || (statblock.accepted?.length ?? 0) > 0 || edited(statblock).length > 0;
}

/** `statblock` as the user worked on it, and so ticked, but where they took its tick away themselves. */
export function withWork(statblock: DraftStatblock): DraftStatblock {
  const included = statblock.unticked !== true;
  return statblock.worked && statblock.included === included ? statblock : { ...statblock, included, worked: true };
}

/** Every id a new statblock may not take: the draft's, and those an import recorded. */
export function takenIds(draft: BookDraft): string[] {
  return [...draft.statblocks.map((statblock) => statblock.id), ...[...draft.saved, ...draft.library].flatMap((each) => (each.of.kind === 'template' ? [] : [each.of.id]))];
}

/**
 * The statblock a box drawn as `frame` takes over: of those it frames, the one that starts where it does, whose name it
 * will hold, then one the user worked on, then the one it shares the most ground with; `null` where it frames none, and is
 * a statblock of its own. A box that runs on into one the user worked on from above may be another creature's, whose name
 * stands there: the work stays with the statblock it was done on, which stays too.
 */
export function takenOver(draft: BookDraft, frame: BoxedStatblock): DraftStatblock | null {
  const rank = (statblock: DraftStatblock): number => (startTogether(boxesOf(statblock), frame) ? 4 : 0) + (worked(statblock, draft) ? 2 : 0) + (statblock.included ? 1 : 0);
  const framing = draft.statblocks.filter((statblock) => {
    const was = boxesOf(statblock);
    return frames(frame, was) && !(worked(statblock, draft) && runsInto(frame, was));
  });
  return framing.sort((a, b) => rank(b) - rank(a) || statblockOverlap(boxesOf(b), frame) - statblockOverlap(boxesOf(a), frame))[0] ?? null;
}

/**
 * The id the statblock boxed as `frame` has: that of the one the user worked on it takes over, else the one its note was
 * written under before the user took it out of the book, else that of a piece it takes over, else a new one.
 */
export function boxedId(draft: BookDraft, frame: BoxedStatblock): string {
  const over = takenOver(draft, frame);
  return (over && worked(over, draft) ? over.id : writtenAt(draft, frame) ?? over?.id) ?? freeId('added-', takenIds(draft), 1);
}

/** The draft with statblock `id` framed by the user as `frame`: what they made of it stays, and it alone stands on that ground beside others they worked on. `doubts`: those of a new one. */
export function withBoxed(draft: BookDraft, id: string, frame: BoxedStatblock, doubts: DraftStatblock['doubts'] = []): BookDraft {
  const place = framed(frame);
  if (!place) return draft;
  const old = draft.statblocks.find((statblock) => statblock.id === id);
  const others = draft.statblocks.filter((statblock) => {
    if (statblock.id === id) return false;
    const ground = boxesOf(statblock);
    return worked(statblock, draft) || !sameGround(ground, frame) || (statblock.included && ranOver(ground, frame));
  });
  const { page: _page, rect: _rect, continuation: _frame, furtherParts: _further, ...rest } = old ?? { id, read: {}, fields: {}, doubts, art: null, templateId: null };
  const statblock: DraftStatblock = { ...rest, ...place, boxed: true, included: old?.unticked !== true };
  const at = bookIndex(others, place.page, place.rect);
  const { removed: was, ...kept } = draft;
  const removed = (was ?? []).filter((each) => !sameGround(each, frame));
  return { ...kept, ...(removed.length > 0 ? { removed } : {}), saved: reframedNotes(draft, id, frame), statblocks: [...others.slice(0, at), statblock, ...others.slice(at)] };
}

/** The draft without statblock `id`, whose ground is remembered, so no reading brings it back. */
export function withoutStatblock(draft: BookDraft, id: string): BookDraft {
  const statblock = draft.statblocks.find((each) => each.id === id);
  if (!statblock) return draft;
  return { ...draft, statblocks: draft.statblocks.filter((each) => each !== statblock), removed: [...(draft.removed ?? []), boxesOf(statblock)] };
}
