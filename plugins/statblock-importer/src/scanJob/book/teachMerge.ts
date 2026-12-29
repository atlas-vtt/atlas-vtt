import type { FieldValue } from '../../atlasModel/statblocks/model/templateTypes';
import type { BookSchema } from '../../ownSchema/bookSchemaRecord';
import { showingHeld, type HeldFor } from '../../ownSchema/heldTemplates';
import { steadyRandom } from '../../ownSchema/stableTemplates';
import type { BoxedStatblock } from '../../textReader/teach/boxes/boxTypes';
import { statblockOverlap } from '../../textReader/teach/boxes/recordParts';
import { TEMPLATE_KEY } from '../noteText';
import type { ReadStatblock, StatblockFields } from '../scanJobTypes';
import { readPlaces, type BookDraft, type DraftStatblock } from './bookDraft';
import { valueAt } from './doubts';
import { bookOrder } from './draftOrder';
import { editedOver } from './editedOver';
import { changedKeys, sameValue } from './fieldChanges';
import { boxesOf, framed, sameFrame, sameGround, startOf, startsIn, startTogether, statblockAt } from './ground';
import { newId, worked } from './ownWork';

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

/** How surely what is read `now` is the draft's statblock `was`: read of it by its id, or starting where it does, or the statblock in the box the user drew; 0 for another creature. */
function likeness(was: DraftStatblock, now: ReadStatblock): number {
  if (now.of !== undefined) return now.of === was.id ? 3 : 0;
  if (startTogether(startOf(was), startOf(now))) return 2;
  return was.boxed && startsIn(startOf(now), boxesOf(was)) ? 1 : 0;
}

/** Each statblock read with the draft's statblock it is. */
function paired(before: readonly DraftStatblock[], read: readonly ReadStatblock[]): Map<ReadStatblock, DraftStatblock> {
  const pairs = read.flatMap((now) => before.flatMap((was) => {
    const like = likeness(was, now);
    return like > 0 ? [{ now, was, like, ground: statblockOverlap(boxesOf(was), boxesOf(now)) }] : [];
  })).sort((a, b) => b.like - a.like || b.ground - a.ground);
  const out = new Map<ReadStatblock, DraftStatblock>();
  const taken = new Set<DraftStatblock>();
  for (const { now, was } of pairs) {
    if (out.has(now) || taken.has(was)) continue;
    out.set(now, was);
    taken.add(was);
  }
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

/** `was` with what is read of it `now`: the work of the user stays, and where there is any (`own`) the frame, but for one read of the box they just drew. */
export function readAs(was: DraftStatblock, now: ReadStatblock, own: boolean, templateId: string | null, pins: readonly Pin[] = []): DraftStatblock {
  const { id, page: _page, rect: _rect, continuation: _frame, furtherParts: _further, read: _read, fields: _fields, doubts: _doubts, regions: _regions, regionsBeyond: _beyond, tokenSources: _sources, accepted: _accepted, templateId: _template, kind: _kind, ...work } = was;
  const accepted = stillAccepted(was, now);
  const pinned = pins.filter((pin) => statblockAt([was], pin.statblock) !== null).map(({ key }) => [key, was.fields[key]] as const);
  const kept = changedKeys(was).length + pinned.length > 0;
  return {
    id,
    ...(framed(boxesOf(own && now.of === undefined ? was : now)) ?? { page: now.page, rect: now.rect }),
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
  const known = new Map([...pairs].map(([now, was]) => [was, readAs(was, now, own.has(was), templateOf(now, was), pins)]));
  const theirs = [...own].map((statblock) => known.get(statblock) ?? statblock);
  const fresh = read.filter((now) => !pairs.has(now) && !theirs.some((each) => startsIn(startOf(now), boxesOf(each))) && draft.removed?.some((gone) => sameFrame(gone, boxesOf(now))) !== true);
  const statblocks = [...theirs, ...[...known].flatMap(([was, now]) => (own.has(was) ? [] : [now]))];
  for (const now of fresh) {
    const { rect, page } = now;
    const id = newId(draft, now, statblocks.map((each) => each.id));
    statblocks.push(readAs({ id, page, rect, read: {}, fields: {}, doubts: [], included: false, art: null, templateId: null }, now, false, templateOf(now, null)));
  }
  // One ticked with all the others stays until something else is read there.
  const stays = draft.statblocks.filter((was) => !own.has(was) && !known.has(was) && was.included && !statblocks.some((each) => sameGround(boxesOf(each), boxesOf(was))));
  return [...statblocks, ...stays].sort(bookOrder);
}

/** `readTemplate`: the template the reading took for the book, which its statblocks that name none are keyed for; `pins`: the values the user confirmed. */
export function mergeTeaching(draft: BookDraft, read: readonly ReadStatblock[], readTemplate: string | null, adopt = false, pins: readonly Pin[] = []): BookDraft {
  const adopting = adopt && readTemplate !== null;
  // A template made from the book stands for the one the reading took.
  const main = adopting || draft.createMode === 'new' ? readTemplate : draft.templateId;
  /** `null` where the statblock is keyed for the draft's template, whichever the reading took for the book. */
  const keyedFor = ({ templateId }: ReadStatblock): string | null => ((templateId ?? readTemplate) === main ? null : templateId ?? readTemplate);
  const statblocks = laidOver(draft, read, (now, was) => (was && !adopting && Object.keys(was.read).length > 0 ? was.templateId : keyedFor(now)), pins);
  const templated = adopting ? { templateId: readTemplate, createMode: draft.createMode === 'with' ? 'with' : 'extended' } as const : { templateId: draft.templateId, createMode: draft.createMode };
  const same = JSON.stringify(statblocks) === JSON.stringify(draft.statblocks) && templated.templateId === draft.templateId && templated.createMode === draft.createMode;
  return same ? draft : { ...draft, ...templated, statblocks };
}

/**
 * A reading of a book by its own print laid over the draft: every statblock names the template of its kind, which the
 * reading made anew, and which keeps a line for every value written before.
 */
export function mergeOwn(draft: BookDraft, found: readonly ReadStatblock[], read: BookSchema): BookDraft {
  const merged = laidOver(draft, found, (now) => now.templateId ?? null);
  const held: HeldFor[] = [...merged.map(({ templateId, fields }) => ({ templateId: templateId ?? '', fields })), ...draft.saved.flatMap(({ base = {} }) => {
    const templateId = base[TEMPLATE_KEY];
    return typeof templateId === 'string' ? [{ templateId, fields: base }] : [];
  })];
  // A key once given stays with its line, whichever reading this is: a note may use it.
  const schema = { keys: { ...draft.schema?.keys, ...read.keys }, templates: showingHeld(read.templates, draft.schema?.templates ?? [], held, steadyRandom()) };
  const known = new Set(schema.templates.map((template) => template.id));
  const statblocks = merged.map((statblock) => (statblock.templateId !== null && known.has(statblock.templateId) ? statblock : { ...statblock, templateId: schema.templates[0]?.id ?? null }));
  const same = JSON.stringify([statblocks, schema]) === JSON.stringify([draft.statblocks, draft.schema]);
  return same ? draft : { ...draft, templateId: null, createMode: 'new', schema, statblocks };
}
