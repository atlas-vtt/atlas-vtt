import type { StatblockTemplate } from '../../atlasModel/statblocks/model/templateTypes';
import type { BoxedStatblock } from '../../textReader/teach/boxes/boxTypes';
import type { ReadStatblock } from '../scanJobTypes';
import { readPlaces, type BookDraft, type DraftStatblock, type DraftToken } from './bookDraft';
import { bookIndex, bookOrder, freeId } from './draftOrder';
import { editedOver } from './editedOver';
import { changedKeys, withoutKeys } from './fieldChanges';
import { boxesOf, framed, isOne, placeOf, sameParts, startsIn, type Place } from './ground';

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

/** The statblocks the user worked on, which a reading reads in the frames they have; a frame just drawn is the reading's to fit. */
export const heldOf = (draft: BookDraft | null): BoxedStatblock[] => draft?.statblocks.flatMap((statblock) => (worked(statblock, draft) && !statblock.drawn ? [boxesOf(statblock)] : [])) ?? [];

/** `statblock` as the user worked on it, and so ticked, but where they took its tick away themselves. */
export function workedOn(statblock: DraftStatblock): DraftStatblock {
  const included = statblock.unticked !== true;
  return statblock.worked && statblock.included === included ? statblock : { ...statblock, included, worked: true };
}

/** The id of a new statblock at `place`, the same for one creature whenever it is found: none a statblock of the draft has, nor one an import recorded, whichever it was of. */
export function newId(draft: Pick<BookDraft, 'statblocks' | 'saved' | 'library'>, place: Place, others: readonly string[] = []): string {
  const taken = [...others, ...draft.statblocks.map((statblock) => statblock.id), ...[...draft.saved, ...draft.library].flatMap((each) => (each.of.kind === 'template' ? [] : [each.of.id]))];
  const { page, rect } = place.parts[0] ?? { page: 0, rect: [0, 0] };
  const id = `at-${page + 1}-${Math.round(rect[0])}-${Math.round(rect[1])}`;
  return taken.includes(id) ? freeId(`${id}-`, taken, 2) : id;
}

/** Of what boxes read by themselves held (`drawn`), what each statblock was read as in the frame it has now. */
export const readInFrame = (draft: BookDraft, drawn: readonly ReadStatblock[]): ReadStatblock[] => draft.statblocks.flatMap((statblock) => drawn.findLast((each) => each.id === statblock.id && sameParts(boxesOf(each), boxesOf(statblock))) ?? []);

/** What nobody worked on is shown at `place` beside the statblocks with work (`own`): it is none the user removed, and does not start on the ground of one of theirs. */
export const standsBeside = (place: Place, own: readonly DraftStatblock[], removed: readonly Place[] = []): boolean => !removed.some((gone) => isOne(gone, place)) && !own.some((each) => startsIn(place, boxesOf(each)));

/** The draft with statblock `id` framed by the user as `frame`: what they made of it stays, and so do the others, but for one nobody worked on that starts in it. `drawn`: the frame is still to be fitted to its statblock; `doubts`: those of a new one. */
export function withBoxed(draft: BookDraft, id: string, frame: Place, drawn: boolean, doubts: DraftStatblock['doubts'] = []): BookDraft {
  const place = framed(frame);
  if (!place) return draft;
  const old = draft.statblocks.find((statblock) => statblock.id === id);
  const others = draft.statblocks.filter((statblock) => statblock !== old && (worked(statblock, draft) || !startsIn(placeOf(statblock), frame)));
  const { page: _page, rect: _rect, continuation: _frame, furtherParts: _further, drawn: _drawn, regions, ...rest } = old ?? { id, read: {}, fields: {}, doubts, art: null, templateId: null, regions: {} };
  // Until it is read, the first line in it is its name.
  const named = frame.name || old?.regions ? { regions: { ...regions, ...(frame.name ? { name: [frame.name] } : {}) } } : {};
  const statblock: DraftStatblock = { ...rest, ...named, ...place, boxed: true, ...(drawn ? { drawn: true } : {}), included: old?.unticked !== true };
  const at = bookIndex(others, place.page, place.rect);
  const { removed: was, ...kept } = draft;
  const removed = (was ?? []).filter((each) => !startsIn(each, frame));
  return { ...kept, ...(removed.length > 0 ? { removed } : {}), statblocks: [...others.slice(0, at), statblock, ...others.slice(at)] };
}

/** The draft without statblock `id`, nor any other nobody worked on of that creature; its place is remembered, so no reading brings it back. */
export function withoutStatblock(draft: BookDraft, id: string): BookDraft {
  const statblock = draft.statblocks.find((each) => each.id === id);
  if (!statblock) return draft;
  const gone = placeOf(statblock);
  return { ...draft, statblocks: draft.statblocks.filter((each) => each !== statblock && (worked(each, draft) || !isOne(placeOf(each), gone))), removed: [...(draft.removed ?? []), gone] };
}

/** A statblock without what was read of it: of its values only those the user changed, `read` as they were and `fields` as they are now. */
export type StatblockWork = Omit<DraftStatblock, 'doubts' | 'regions' | 'regionsBeyond' | 'tokenSources' | 'kind'>;

/** What the user did to a draft: nothing the reader made of it. */
export interface DraftWork {
  readonly statblocks: readonly StatblockWork[];
  readonly tokens: readonly DraftToken[];
  readonly removed?: readonly Place[];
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
 * and until then nothing is doubted of the statblocks worked on; nor of one framed otherwise now. `sheets`: the templates
 * of the book as they were when that work was done, whose lines its values were typed on.
 */
export function withWork({ removed: _now, ...draft }: BookDraft, work: DraftWork, again: boolean, sheets: readonly StatblockTemplate[] = []): BookDraft {
  const left = new Set(draft.statblocks);
  const statblocks = work.statblocks.map((own): DraftStatblock => {
    const now = draft.statblocks.find((each) => each.id === own.id) ?? [...left].find((each) => !worked(each, draft) && isOne(placeOf(each), placeOf(own)));
    if (!now) return { ...own, doubts: [] };
    left.delete(now);
    // What was read in another frame tells nothing of this one, its name's place least.
    const here = sameParts(boxesOf(now), boxesOf(own));
    const places = { ...(here ? readPlaces(now) : {}), ...(now.kind === undefined ? {} : { kind: now.kind }) };
    const doubts = again || !here ? [] : now.doubts;
    // An edit is what differs from what was read when it was made, whatever this reading makes of it.
    const read = { ...withoutKeys(now.read, changedKeys(own)), ...own.read };
    return { ...own, read, fields: editedOver(own, now.read), doubts, ...places, ...(draft.schema ? { templateId: now.templateId } : {}) };
  });
  const theirs = statblocks.filter((each) => worked(each, draft));
  const others = [...left].flatMap((each) => (!each.boxed && standsBeside(placeOf(each), theirs, work.removed) ? [untouched(each)] : []));
  const schema = draft.schema && { ...draft.schema, templates: [...sheets, ...draft.schema.templates.filter(({ id }) => !sheets.some((sheet) => sheet.id === id))] };
  return { ...draft, ...(schema ? { schema } : {}), tokens: work.tokens, ...(work.removed ? { removed: work.removed } : {}), statblocks: [...statblocks, ...others].sort(bookOrder) };
}
