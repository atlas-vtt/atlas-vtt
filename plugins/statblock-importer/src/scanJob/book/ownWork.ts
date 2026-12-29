import type { BoxedStatblock } from '../../textReader/teach/boxes/boxTypes';
import type { HeldStatblock } from '../../textReader/teach/heldStatblocks';
import type { ReadStatblock } from '../scanJobTypes';
import type { BookDraft, DraftStatblock, DraftToken } from './bookDraft';
import { bookIndex, bookOrder, freeId } from './draftOrder';
import { editedOver } from './editedOver';
import { changedKeys } from './fieldChanges';
import { boxesOf, framed, sameGround, sameParts, startOf, ROOM, startsIn, startTogether, type Start } from './ground';

/**
 * What the user made of a book's statblocks, which nothing read takes away. A statblock has an id for life; its work (a
 * box, an edit, art, a tick set by hand, a note an import wrote) belongs to that id, and only the user changes its frame.
 * What they did is told apart from what was read (`workOf`), so it can be laid over another reading (`withWork`). Pure.
 */

/** The user worked on the statblock, or an import wrote it. */
export function worked(statblock: DraftStatblock, { saved, library }: Pick<BookDraft, 'saved' | 'library'>): boolean {
  return statblock.boxed === true || statblock.worked === true || statblock.ticked === true || statblock.art !== null || statblock.artRemovedInVault === true
    || (statblock.accepted?.length ?? 0) > 0 || [...saved, ...library].some((each) => each.of.kind !== 'template' && each.of.id === statblock.id) || changedKeys(statblock).length > 0;
}

/** The statblocks the user worked on, which a reading reads in the frames they have. */
export const heldOf = (draft: BookDraft | null): HeldStatblock[] => draft?.statblocks.flatMap((statblock) => (worked(statblock, draft) ? [{ id: statblock.id, frame: boxesOf(statblock) }] : [])) ?? [];

/** `statblock` as the user worked on it, and so ticked, but where they took its tick away themselves. */
export function workedOn(statblock: DraftStatblock): DraftStatblock {
  const included = statblock.unticked !== true;
  return statblock.worked && statblock.included === included ? statblock : { ...statblock, included, worked: true };
}

/** The id of a new statblock that starts at `place`: none a statblock of the draft has, nor one an import recorded, whichever it was of. */
export function newId(draft: Pick<BookDraft, 'statblocks' | 'saved' | 'library'>, { page, rect }: Pick<Start, 'page' | 'rect'>, others: readonly string[] = []): string {
  const taken = [...others, ...draft.statblocks.map((statblock) => statblock.id), ...[...draft.saved, ...draft.library].flatMap((each) => (each.of.kind === 'template' ? [] : [each.of.id]))];
  const id = `at-${page + 1}-${Math.round(rect[0])}-${Math.round(rect[1])}`;
  return taken.includes(id) ? freeId(`${id}-`, taken, 2) : id;
}

/** Of what boxes read by themselves held (`drawn`), what each statblock was read as in the frame it has now. */
export const readInFrame = (draft: BookDraft, drawn: readonly ReadStatblock[]): ReadStatblock[] => draft.statblocks.flatMap((statblock) => drawn.findLast((each) => each.id === statblock.id && sameParts(boxesOf(each), boxesOf(statblock))) ?? []);

/** The statblock a box that starts at `start` frames anew: the one whose name line is the box's first, or where one of the two is not known, that starts about there; `null` for a statblock of its own. */
export function boxedAnew(draft: BookDraft, start: Start): DraftStatblock | null {
  const away = ({ rect }: DraftStatblock): number => Math.abs(rect[1] - start.rect[1]);
  return draft.statblocks.filter((statblock) => {
    const own = startOf(statblock);
    return startTogether(own, start, own.name && start.name ? undefined : ROOM);
  }).sort((a, b) => away(a) - away(b))[0] ?? null;
}

/** The draft with statblock `id` framed by the user as `frame`: what they made of it stays, and so do the others, but for one nobody worked on that starts in it. `doubts`: those of a new one. */
export function withBoxed(draft: BookDraft, id: string, frame: BoxedStatblock, doubts: DraftStatblock['doubts'] = []): BookDraft {
  const place = framed(frame);
  if (!place) return draft;
  const old = draft.statblocks.find((statblock) => statblock.id === id);
  const others = draft.statblocks.filter((statblock) => statblock !== old && (worked(statblock, draft) || !startsIn(startOf(statblock), frame)));
  const { page: _page, rect: _rect, continuation: _frame, furtherParts: _further, ...rest } = old ?? { id, read: {}, fields: {}, doubts, art: null, templateId: null };
  const statblock: DraftStatblock = { ...rest, ...place, boxed: true, included: old?.unticked !== true };
  const at = bookIndex(others, place.page, place.rect);
  const { removed: was, ...kept } = draft;
  const removed = (was ?? []).filter((each) => !sameGround(each, frame));
  return { ...kept, ...(removed.length > 0 ? { removed } : {}), statblocks: [...others.slice(0, at), statblock, ...others.slice(at)] };
}

/** The draft without statblock `id`, whose ground is remembered, so no reading brings it back. */
export function withoutStatblock(draft: BookDraft, id: string): BookDraft {
  const statblock = draft.statblocks.find((each) => each.id === id);
  if (!statblock) return draft;
  return { ...draft, statblocks: draft.statblocks.filter((each) => each !== statblock), removed: [...(draft.removed ?? []), boxesOf(statblock)] };
}

/** A statblock without what was read of it: of its values only those the user changed, `read` as they were and `fields` as they are now. */
export type StatblockWork = Omit<DraftStatblock, 'doubts' | 'regions' | 'regionsBeyond' | 'tokenSources' | 'kind'>;

/** What the user did to a draft: nothing the reader made of it. */
export interface DraftWork {
  readonly statblocks: readonly StatblockWork[];
  readonly tokens: readonly DraftToken[];
  readonly removed?: readonly BoxedStatblock[];
}

function statblockWork(statblock: DraftStatblock): StatblockWork {
  const { doubts: _doubts, regions: _regions, regionsBeyond: _beyond, tokenSources: _sources, kind: _kind, ...work } = statblock;
  const changed = new Set(changedKeys(statblock));
  const only = (fields: DraftStatblock['fields']): DraftStatblock['fields'] => Object.fromEntries(Object.entries(fields).filter(([key]) => changed.has(key)));
  return { ...work, read: only(statblock.read), fields: only(statblock.fields) };
}

/** What the user did to `draft`; also of statblock `about`, where they did nothing to it yet. */
export function workOf(draft: BookDraft, about: string | null = null): DraftWork {
  const statblocks = draft.statblocks.filter((statblock) => statblock.id === about || statblock.included || statblock.unticked || worked(statblock, draft)).map(statblockWork);
  return { statblocks, tokens: draft.tokens, ...(draft.removed ? { removed: draft.removed } : {}) };
}

/** A statblock as it was read, with nothing the user did. */
function untouched({ worked: _worked, ticked: _ticked, unticked: _unticked, accepted: _accepted, artRemovedInVault: _gone, ...statblock }: DraftStatblock): DraftStatblock {
  return { ...statblock, fields: statblock.read, included: false, art: null };
}

/**
 * The draft with `work` in place of what the user did to it, over what is read there now. `again`: it is read again next,
 * and until then nothing is doubted of the statblocks worked on; nor of one framed otherwise now.
 */
export function withWork({ removed: _now, ...draft }: BookDraft, work: DraftWork, again: boolean): BookDraft {
  const left = new Set(draft.statblocks);
  const statblocks = work.statblocks.map((own): DraftStatblock => {
    const now = draft.statblocks.find((each) => each.id === own.id) ?? [...left].find((each) => !worked(each, draft) && startTogether(startOf(each), startOf(own)));
    if (!now) return { ...own, doubts: [] };
    left.delete(now);
    const { regions, regionsBeyond, tokenSources, kind } = now;
    const places = { ...(regions ? { regions } : {}), ...(regionsBeyond ? { regionsBeyond } : {}), ...(tokenSources ? { tokenSources } : {}), ...(kind === undefined ? {} : { kind }) };
    const doubts = again || !sameParts(boxesOf(now), boxesOf(own)) ? [] : now.doubts;
    return { ...own, read: now.read, fields: editedOver(own, now.read), doubts, ...places, ...(draft.schema ? { templateId: now.templateId } : {}) };
  });
  const others = [...left].flatMap((each) => (each.boxed ? [] : [untouched(each)]));
  return { ...draft, tokens: work.tokens, ...(work.removed ? { removed: work.removed } : {}), statblocks: [...statblocks, ...others].sort(bookOrder) };
}
