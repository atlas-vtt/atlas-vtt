import type { FieldValue } from '../../atlasModel/statblocks/model/templateTypes';
import type { BookSchema } from '../../ownSchema/bookSchemaRecord';
import { showingHeld, type HeldFor } from '../../ownSchema/heldTemplates';
import { steadyRandom } from '../../ownSchema/stableTemplates';
import type { BoxedStatblock } from '../../textReader/teach/boxes/boxTypes';
import { TEMPLATE_KEY } from '../noteText';
import type { ReadStatblock, StatblockFields } from '../scanJobTypes';
import { asDrafted, readPlaces, type BookDraft, type DraftStatblock } from './bookDraft';
import { valueAt } from './doubts';
import { bookOrder } from './draftOrder';
import { editedOver } from './editedOver';
import { changedKeys, sameValue } from './fieldChanges';
import { boxesOf, framed, isOne, placeOf, sameParts, sameStatblock, startsIn } from './ground';
import { newId, standsBeside, worked } from './ownWork';

/**
 * A new reading of a book laid over its draft. A statblock the user worked on keeps its id, its frame and its work: it
 * takes the values read of it, and nothing else that is read starts on its ground. The rest of the draft is what is read
 * now, a creature found again under the id and the tick it had; one found anew is not ticked, and none comes back where
 * the user removed one. The same reading laid over again changes nothing. A reading for a game system the book was just
 * set to (`adopt`) brings its templates too: the one most of the book was read into becomes the draft's, and each
 * statblock takes the template its kind was read into. Pure.
 */

/** A value the user confirmed on a statblock: a new reading keeps it as they confirmed it, as it keeps one they changed. */
export interface Pin {
  readonly statblock: BoxedStatblock;
  readonly key: string;
}

/** Each statblock read with the draft's statblock it is: the one the reading says it is of, else the one framed alike, or whose name stands where its does. */
function paired(before: readonly DraftStatblock[], read: readonly ReadStatblock[]): Map<ReadStatblock, DraftStatblock> {
  const out = new Map<ReadStatblock, DraftStatblock>();
  const left = new Set(before);
  const pair = (now: ReadStatblock, is: (was: DraftStatblock) => boolean): void => {
    const was = [...left].find(is);
    if (!was) return;
    left.delete(was);
    out.set(now, was);
  };
  for (const now of read) if (now.of !== undefined) pair(now, (was) => was.id === now.of);
  for (const is of [sameParts, isOne]) for (const now of read) if (now.of === undefined && !out.has(now)) pair(now, (was) => is(placeOf(was), placeOf(now)));
  return out;
}

/** The doubts the user accepted that are still doubted of the same values; of a statblock whose reading is not known, every one. */
function stillAccepted({ accepted = [], doubts, read }: DraftStatblock, now: ReadStatblock): string[] {
  return accepted.filter((flag) => {
    const doubt = now.doubts.find((each) => each.flag === flag);
    return doubt !== undefined && (doubts.length === 0 || doubt.paths.every((path) => sameValue(valueAt(read, path), valueAt(now.fields, path))));
  });
}

const withoutGaps = (fields: Readonly<Record<string, FieldValue | undefined>>): StatblockFields => Object.fromEntries(Object.entries(fields).flatMap(([key, value]) => (value === undefined ? [] : [[key, value]])));

/** `was` with what is read of it `now`: the work of the user stays, and where there is any (`own`) the frame, but for one they just drew. */
export function readAs(was: DraftStatblock, now: ReadStatblock, own: boolean, templateId: string | null, pins: readonly Pin[] = []): DraftStatblock {
  const { id, page: _page, rect: _rect, continuation: _frame, furtherParts: _further, read: _read, fields: _fields, doubts: _doubts, regions: _regions, regionsBeyond: _beyond, tokenSources: _sources, accepted: _accepted, templateId: _template, kind: _kind, drawn, ...work } = was;
  const accepted = stillAccepted(was, now);
  const pinned = pins.filter((pin) => sameStatblock(pin.statblock, boxesOf(was))).map(({ key }) => [key, was.fields[key]] as const);
  const kept = changedKeys(was).length + pinned.length > 0;
  return {
    id,
    ...(framed(boxesOf(own && !(drawn && now.of !== undefined) ? was : now)) ?? { page: now.page, rect: now.rect }),
    read: now.fields,
    fields: kept ? withoutGaps({ ...editedOver(was, now.fields), ...Object.fromEntries(pinned) }) : now.fields,
    doubts: now.doubts,
    ...readPlaces(now),
    ...(accepted.length > 0 ? { accepted } : {}),
    ...work,
    templateId,
    ...(now.kind !== undefined ? { kind: now.kind } : {}),
  };
}

/** The statblocks of the draft with `read` laid over them, in the order of the book; `templateOf`: the template each names. */
function laidOver(draft: BookDraft, read: readonly ReadStatblock[], templateOf: (now: ReadStatblock, was: DraftStatblock | null) => string | null, pins: readonly Pin[] = []): DraftStatblock[] {
  const own = new Set(draft.statblocks.filter((statblock) => worked(statblock, draft)));
  const pairs = paired(draft.statblocks, read);
  const readOf = new Map([...pairs].map(([now, was]) => [was, now]));
  const as = (was: DraftStatblock, now: ReadStatblock, found: DraftStatblock | null = was): DraftStatblock => readAs(was, now, own.has(was), templateOf(now, found), pins);
  const theirs = [...own].map((was) => ((now) => (now ? as(was, now) : was))(readOf.get(was)));
  const statblocks = [...theirs];
  for (const now of read) {
    const was = pairs.get(now);
    if ((was && own.has(was)) || !standsBeside(placeOf(now), theirs, draft.removed)) continue;
    const taken = statblocks.map((each) => each.id);
    // One of a box taught whose statblock this draft never had keeps the id it is taught by.
    const id = now.of !== undefined && !taken.includes(now.of) ? now.of : newId(draft, placeOf(now), taken);
    statblocks.push(was ? as(was, now) : as({ id, page: now.page, rect: now.rect, read: {}, fields: {}, doubts: [], included: false, art: null, templateId: null }, now, null));
  }
  // One ticked with all the others stays until something else is read there.
  const stays = draft.statblocks.filter((was) => !own.has(was) && !readOf.has(was) && was.included && !statblocks.some((each) => startsIn(placeOf(each), boxesOf(was)) || startsIn(placeOf(was), boxesOf(each))));
  return [...statblocks, ...stays].sort(bookOrder);
}

/** `readTemplate`: the template the reading took for the book, which its statblocks that name none are keyed for; `pins`: the values the user confirmed. */
export function mergeTeaching(draft: BookDraft, read: readonly ReadStatblock[], readTemplate: string | null, adopt = false, pins: readonly Pin[] = []): BookDraft {
  const adopting = adopt && readTemplate !== null;
  // A template made from the book stands for the one the reading took.
  const main = adopting || draft.createMode === 'new' ? readTemplate : draft.templateId;
  /** `null` where the statblock is keyed for the draft's template, whichever the reading took for the book. */
  const keyedFor = ({ templateId }: ReadStatblock): string | null => ((templateId ?? readTemplate) === main ? null : templateId ?? readTemplate);
  const statblocks = laidOver(draft, read.map((now) => asDrafted(now, false)), (now, was) => (was && !adopting && Object.keys(was.read).length > 0 ? was.templateId : keyedFor(now)), pins);
  const templated = adopting ? { templateId: readTemplate, createMode: draft.createMode === 'with' ? 'with' : 'extended' } as const : { templateId: draft.templateId, createMode: draft.createMode };
  const same = JSON.stringify(statblocks) === JSON.stringify(draft.statblocks) && templated.templateId === draft.templateId && templated.createMode === draft.createMode;
  return same ? draft : { ...draft, ...templated, statblocks };
}

/**
 * A reading of a book by its own print laid over the draft: every statblock names the template of its kind, which the
 * reading made anew, and which keeps a line for every value written before.
 */
export function mergeOwn(draft: BookDraft, found: readonly ReadStatblock[], read: BookSchema): BookDraft {
  const merged = laidOver(draft, found.map((now) => asDrafted(now, true)), (now) => now.templateId ?? null);
  const held: HeldFor[] = [...merged.map(({ templateId, fields }) => ({ templateId: templateId ?? '', fields })), ...draft.saved.flatMap(({ of, base = {} }) => {
    // A note goes over to its statblock's template of now, with the values the user wrote in it.
    const now = of.kind === 'note' ? merged.find(({ id }) => id === of.id)?.templateId : undefined;
    return [base[TEMPLATE_KEY], now].flatMap((templateId) => (typeof templateId === 'string' ? [{ templateId, fields: base }] : []));
  })];
  // A key once given stays with its line, whichever reading this is: a note may use it.
  const schema = { keys: { ...draft.schema?.keys, ...read.keys }, templates: showingHeld(read.templates, draft.schema?.templates ?? [], held, steadyRandom()) };
  const known = new Set(schema.templates.map((template) => template.id));
  const statblocks = merged.map((statblock) => (statblock.templateId !== null && known.has(statblock.templateId) ? statblock : { ...statblock, templateId: schema.templates[0]?.id ?? null }));
  const same = JSON.stringify([statblocks, schema]) === JSON.stringify([draft.statblocks, draft.schema]);
  return same ? draft : { ...draft, templateId: null, createMode: 'new', schema, statblocks };
}
