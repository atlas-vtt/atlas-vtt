import type { FieldValue, StatblockTemplate } from '../../atlasModel/statblocks/model/templateTypes';
import { saidAlike, type BookCorrection } from '../../ownSchema/bookCorrection';
import type { BookSchema } from '../../ownSchema/bookSchemaRecord';
import { showingHeld, type HeldFor } from '../../ownSchema/heldTemplates';
import { isKeptId, readsAlike, withKeptSheets } from '../../ownSchema/keptSheets';
import { steadyRandom } from '../../ownSchema/stableTemplates';
import { roleOfKey } from '../../ownSchema/tokenFields';
import type { BoxedStatblock } from '../../textReader/teach/boxes/boxTypes';
import { TEMPLATE_KEY } from '../noteText';
import type { ReadStatblock, StatblockFields } from '../scanJobTypes';
import { asDrafted, readPlaces, type BookDraft, type DraftStatblock } from './bookDraft';
import { valueAt } from './doubts';
import { bookOrder } from './draftOrder';
import { editedOver } from './editedOver';
import { changedKeys, sameValue } from './fieldChanges';
import { boxesOf, framed, isOne, placeOf, sameParts, sameStatblock, startsIn } from './ground';
import { withSaid } from './keptReading';
import { keepsReading, standsBeside, worked } from './ownWork';

/**
 * A new reading of a book laid over its draft. A statblock the user worked on keeps its id, its frame and its work: it
 * takes the values read of it, and nothing else that is read starts on its ground. The rest of the draft is what is read
 * now, a creature found again under the id and the tick it had. Nothing the user drew no box around comes in: they choose
 * each statblock, and look at it as they do. The same reading laid over again changes nothing. A reading for a game system the book was just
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
  const { id, page: _page, rect: _rect, continuation: _frame, furtherParts: _further, offers: _offers, read: _read, fields: _fields, doubts: _doubts, regions: _regions, regionsBeyond: _beyond, tokenSources: _sources, accepted: _accepted, templateId: _template, kind: _kind, drawn, anew: _anew, otherwise: _otherwise, ...work } = was;
  const accepted = stillAccepted(was, now);
  const pinned = pins.filter((pin) => sameStatblock(pin.statblock, boxesOf(was))).map(({ key }) => [key, was.fields[key]] as const);
  const kept = changedKeys(was).length + pinned.length > 0;
  return {
    id,
    ...(framed(boxesOf(own && !(drawn && now.of !== undefined) ? was : now)) ?? { page: now.page, rect: now.rect }),
    ...(now.offers ? { offers: now.offers } : {}),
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

/** `draft` without the statblocks an earlier version found by itself and the user did nothing with: they drew no box around them. */
export function onlyDrawn(draft: BookDraft): BookDraft {
  const statblocks = draft.statblocks.filter((statblock) => statblock.included || worked(statblock, draft));
  return statblocks.length === draft.statblocks.length ? draft : { ...draft, statblocks };
}

/** The statblocks of the draft with `read` laid over them, in the order of the book; `templateOf`: the template each names; `kept`: one that keeps its reading, `null` for any other. */
function laidOver(draft: BookDraft, read: readonly ReadStatblock[], templateOf: (now: ReadStatblock, was: DraftStatblock | null) => string | null, pins: readonly Pin[] = [], kept: (was: DraftStatblock, now: ReadStatblock) => DraftStatblock | null = () => null): DraftStatblock[] {
  const own = new Set(draft.statblocks.filter((statblock) => worked(statblock, draft)));
  const pairs = paired(draft.statblocks, read);
  const readOf = new Map([...pairs].map(([now, was]) => [was, now]));
  const as = (was: DraftStatblock, now: ReadStatblock, found: DraftStatblock | null = was): DraftStatblock => readAs(was, now, own.has(was), templateOf(now, found), pins);
  const theirs = [...own].map((was) => ((now) => (now ? kept(was, now) ?? as(was, now) : was))(readOf.get(was)));
  const statblocks = [...theirs];
  for (const now of read) {
    const was = pairs.get(now);
    if ((was && own.has(was)) || !standsBeside(placeOf(now), theirs, draft.removed)) continue;
    if (was) statblocks.push(as(was, now));
    // What the reader finds by itself stays out: a statblock is there because the user drew a box around it. One of a box taught whose statblock this draft never had keeps the id it is taught by.
    else if (now.of !== undefined && !statblocks.some(({ id }) => id === now.of)) statblocks.push(as({ id: now.of, page: now.page, rect: now.rect, read: {}, fields: {}, doubts: [], boxed: true, included: true, art: null, templateId: null }, now, null));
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
 * reading made anew, and which keeps a line for every value written before. One the user has worked on keeps the reading
 * it has (`keepsReading`), but for what they said of the book's words since (`corrections`): what a box drawn elsewhere
 * makes of it is told, and not laid.
 */
export function mergeOwn(draft: BookDraft, found: readonly ReadStatblock[], read: BookSchema, corrections: readonly BookCorrection[] = []): BookDraft {
  const alike = saidAlike(draft.through ?? [], corrections);
  const readings = new Map<string, ReadStatblock>();
  const stays = (was: DraftStatblock, now: ReadStatblock): DraftStatblock | null => {
    const kept = !keepsReading(was, draft) ? null : alike ? was : withSaid(was, now);
    const lines = kept ? changedKeys({ read: was.read, fields: kept.read }).filter((key) => roleOfKey(key) === null) : [];
    // A word on its lines that makes it of another kind sets it out anew.
    if (!kept || (lines.length > 0 && now.templateId !== was.templateId && !isKeptId(was.templateId ?? ''))) return null;
    readings.set(was.id, now);
    return kept;
  };
  const merged = laidOver(draft, found.map((now) => asDrafted(now, true)), (now) => now.templateId ?? null, [], stays);
  const held: HeldFor[] = [...merged.map(({ templateId, fields }) => ({ templateId: templateId ?? '', fields })), ...draft.saved.flatMap(({ of, base = {} }) => {
    // A note goes over to its statblock's template of now, with the values the user wrote in it.
    const now = of.kind === 'note' ? merged.find(({ id }) => id === of.id)?.templateId : undefined;
    return [base[TEMPLATE_KEY], now].flatMap((templateId) => (typeof templateId === 'string' ? [{ templateId, fields: base }] : []));
  })];
  // A key once given stays with its line, whichever reading this is: a note may use it.
  const before = draft.schema?.templates ?? [];
  const sheets = withKeptSheets(showingHeld(read.templates, before, held, steadyRandom()), before, merged.flatMap(({ id, templateId, fields }) => (readings.has(id) && templateId !== null ? [{ id, templateId, fields, from: readings.get(id)?.templateId ?? templateId, changed: changedKeys({ read: draft.statblocks.find((was) => was.id === id)?.fields ?? {}, fields }) }] : [])));
  const schema = { keys: { ...draft.schema?.keys, ...read.keys }, templates: sheets.templates };
  const known = new Set(schema.templates.map((template) => template.id));
  const templateOf = (id: string | null | undefined, templates = schema.templates): StatblockTemplate | undefined => templates.find((template) => template.id === id);
  const statblocks = merged.map((own): DraftStatblock => {
    const templateId = sheets.moved.get(own.id) ?? own.templateId;
    const { otherwise: _otherwise, ...statblock } = templateId !== null && known.has(templateId) ? (templateId === own.templateId ? own : { ...own, templateId }) : { ...own, templateId: schema.templates[0]?.id ?? null };
    const [now, was] = [readings.get(own.id), templateOf(statblock.templateId)];
    const is = templateOf(now?.templateId, read.templates);
    return now && was && is && !readsAlike({ template: was, fields: own.read }, { template: is, fields: now.fields }) ? { ...statblock, otherwise: true } : statblock;
  });
  const { through: _through, ...rest } = draft;
  const next: BookDraft = { ...rest, templateId: null, createMode: 'new', schema, statblocks, ...(corrections.length > 0 ? { through: corrections } : {}) };
  return JSON.stringify([statblocks, schema, next.through]) === JSON.stringify([draft.statblocks, draft.schema, draft.through]) ? draft : next;
}
