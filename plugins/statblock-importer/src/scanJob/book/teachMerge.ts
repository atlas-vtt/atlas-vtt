import type { BoxedStatblock } from '../../textReader/teach/boxes/boxTypes';
import { statblockOverlap } from '../../textReader/teach/boxes/recordParts';
import { statblockName, type ReadStatblock, type StatblockFields } from '../scanJobTypes';
import type { BookSchema } from '../../ownSchema/bookSchemaRecord';
import { showingHeld } from '../../ownSchema/heldTemplates';
import { steadyRandom } from '../../ownSchema/stableTemplates';
import { TEMPLATE_KEY } from '../noteText';
import { readPlaces, type BookDraft, type DraftStatblock } from './bookDraft';
import { valueAt } from './doubts';
import { bookOrder, freeId } from './draftOrder';
import { editedOver } from './editedOver';
import { sameValue } from './fieldChanges';
import { boxesOf, framed, frames, runsInto, sameFrame, sameGround, startTogether, statblockAt } from './ground';
import { writtenAt } from './importRecord';
import { edited, takenIds, worked } from './ownWork';

/**
 * A new reading of a book a user teaches, laid over its draft. A statblock read again on the ground of one of the draft
 * (`frames`) keeps that one's id and what the user made of it: the values they changed, the doubts they accepted, its
 * art, its tick, its template and the box they drew; the rest is the new reading's. One the user worked on comes before
 * one they did not. A statblock the new reading brings is added, not ticked, but none on ground the user removed one
 * from, none in a box the user drew, and none found anew on the ground of a statblock they worked on, but one that comes
 * from above it under another name: no second copy stands over their work. One of the draft it no longer finds goes, unless the user worked on it, an import wrote it, or
 * it is ticked and nothing else is read there. One found where an import wrote the note of a statblock since taken out of
 * the book is that one again (`writtenAt`). The same reading laid over again changes nothing. A reading for a game
 * system the book was just set to (`adopt`) brings its templates too: the one most of the book was read
 * into becomes the draft's, and each statblock takes the template its kind was read into. Pure.
 */

/** A value the user confirmed on a statblock: a new reading keeps it as they confirmed it, as it keeps one they changed. */
export interface Pin {
  readonly statblock: BoxedStatblock;
  readonly key: string;
}

/** The keys of `statblock` the user confirmed: pins on its first page sharing at least half of its ground. */
function pinnedKeys(statblock: DraftStatblock, pins: readonly Pin[]): string[] {
  return pins.filter((pin) => statblockAt([statblock], pin.statblock) !== null).map((pin) => pin.key);
}

/** The values read now, with every value the user changed or confirmed in `before` as they have it, a value they cleared left out. */
export function keptFields(before: DraftStatblock, read: StatblockFields, pins: readonly Pin[] = []): StatblockFields {
  const fields: Record<string, StatblockFields[string]> = { ...read };
  for (const key of new Set([...edited(before), ...pinnedKeys(before, pins)])) {
    const value = before.fields[key];
    if (value === undefined) delete fields[key];
    else fields[key] = value;
  }
  return fields;
}

/** A statblock of the draft or the reading, with its frame. */
interface Placed<T> {
  readonly of: T;
  readonly frame: BoxedStatblock;
}

const placed = <T extends ReadStatblock | DraftStatblock>(statblocks: readonly T[]): Placed<T>[] => statblocks.map((of) => ({ of, frame: boxesOf(of) }));

/** Frames that share this much of their ground are the same as before. */
const UNCHANGED = 0.75;

const nameOf = (fields: StatblockFields): string => statblockName({ fields })?.toLowerCase() ?? '';

function sameName(now: ReadStatblock, was: DraftStatblock): boolean {
  const name = nameOf(now.fields);
  return name !== '' && (name === nameOf(was.read) || name === nameOf(was.fields));
}

/**
 * Each statblock read with the draft's statblock it is. One read under the name it had is that one, then one that starts
 * where it did, so the user's values stay with their creature; then one framed as before; then those the user worked on,
 * and the pairs sharing the most ground. One the user worked on is only a statblock read under its name or where it
 * starts: on that ground alone, another creature's frame may run over it. One the user framed is a statblock read in that
 * frame, whatever it is called there, never a larger one around it.
 */
function paired(before: readonly Placed<DraftStatblock>[], read: readonly Placed<ReadStatblock>[], own: ReadonlySet<DraftStatblock>): Map<ReadStatblock, DraftStatblock> {
  const pairs = read.flatMap((now) => before.flatMap((was) => {
    if (!frames(now.frame, was.frame) || (was.of.boxed && !sameFrame(now.frame, was.frame))) return [];
    const ground = statblockOverlap(was.frame, now.frame);
    const named = sameName(now.of, was.of);
    const together = startTogether(was.frame, now.frame);
    if (own.has(was.of) && !named && !together && (!was.of.boxed || runsInto(now.frame, was.frame))) return [];
    return [{ now: now.of, was: was.of, ground, rank: (named ? 8 : 0) + (together ? 4 : 0) + (ground >= UNCHANGED ? 2 : 0) + (own.has(was.of) ? 1 : 0) }];
  }));
  pairs.sort((a, b) => b.rank - a.rank || b.ground - a.ground);
  const out = new Map<ReadStatblock, DraftStatblock>();
  const taken = new Set<DraftStatblock>();
  for (const { now, was } of pairs) {
    if (out.has(now) || taken.has(was)) continue;
    out.set(now, was);
    taken.add(was);
  }
  return out;
}

/**
 * The statblocks read that the draft takes: none on the user's own ground but the ones that are theirs, and beside one
 * they did not box, another creature's that runs on into it from above.
 */
function taking(draft: BookDraft, read: readonly Placed<ReadStatblock>[], pairs: ReadonlyMap<ReadStatblock, DraftStatblock>, own: ReadonlySet<DraftStatblock>): Placed<ReadStatblock>[] {
  const framedNow = new Map([...pairs].map(([now, was]) => [was, now]));
  const theirs = [...own].map((statblock) => ({ of: statblock, boxed: statblock.boxed === true, frame: boxesOf(statblock.boxed ? statblock : framedNow.get(statblock) ?? statblock) }));
  return read.filter(({ of, frame }) => {
    const was = pairs.get(of);
    if (was && own.has(was)) return true;
    if (draft.removed?.some((gone) => sameFrame(gone, frame))) return false;
    return !theirs.some((each) => (each.boxed || (!was && (sameName(of, each.of) || !runsInto(frame, each.frame)))) && sameGround(each.frame, frame));
  });
}

/** What the merge asks of the reading it lays over: the values a statblock shows, those of `old` the user has a hand in kept, the doubts still accepted, and the template it names. */
interface Laying {
  readonly fields: (old: DraftStatblock, now: ReadStatblock) => StatblockFields;
  readonly accepted: (old: DraftStatblock, now: ReadStatblock) => readonly string[] | undefined;
  readonly templateId: (now: ReadStatblock, old: DraftStatblock | null) => string | null;
}

/**
 * The draft's statblock for `statblock` read now, with what the user made of `old`, the one it is; its keys in the order a
 * draft file holds them, so one unchanged reads the same.
 */
function draftStatblock(id: string, statblock: ReadStatblock, old: DraftStatblock | null, laying: Laying): DraftStatblock {
  const accepted = old ? laying.accepted(old, statblock) : undefined;
  return {
    id,
    ...(framed(boxesOf(old?.boxed ? old : statblock)) ?? { page: statblock.page, rect: statblock.rect }),
    read: statblock.fields,
    fields: old ? laying.fields(old, statblock) : statblock.fields,
    doubts: statblock.doubts,
    ...readPlaces(statblock),
    ...(accepted && accepted.length > 0 ? { accepted } : {}),
    included: old?.included ?? false,
    ...(old?.unticked ? { unticked: true } : {}),
    ...(old?.boxed ? { boxed: true } : {}),
    ...(old?.worked ? { worked: true } : {}),
    art: old?.art ?? null,
    ...(old?.artRemovedInVault ? { artRemovedInVault: true } : {}),
    templateId: laying.templateId(statblock, old),
    ...(statblock.kind !== undefined ? { kind: statblock.kind } : {}),
  };
}

/** What a reading's statblock is keyed for in the draft: `null` where that is the draft's template (`main`), whichever the reading took for the book (`readTemplate`). */
function keyedFor(statblock: ReadStatblock, readTemplate: string | null, main: string | null): string | null {
  const own = statblock.templateId ?? readTemplate;
  return own === main ? null : own;
}

/** The statblocks of the draft with `read` laid over them, in the order of the book. */
function laidOver(draft: BookDraft, read: readonly ReadStatblock[], laying: Laying): DraftStatblock[] {
  const before = placed(draft.statblocks);
  const own = new Set(draft.statblocks.filter((statblock) => worked(statblock, draft)));
  const pairs = paired(before, placed(read), own);
  const taken = taking(draft, placed(read), pairs, own);
  const kept = new Set(taken.flatMap(({ of }) => pairs.get(of) ?? []));
  const stays = before.flatMap(({ of, frame }) => {
    if (kept.has(of)) return [];
    return own.has(of) || (of.included && !taken.some((each) => sameGround(each.frame, frame))) ? [of] : [];
  });
  const ids = takenIds(draft);
  const held = new Set([...kept, ...stays].map((statblock) => statblock.id));
  const statblocks = taken.map(({ of: statblock }) => {
    const old = pairs.get(statblock) ?? null;
    const written = old ? null : writtenAt(draft, boxesOf(statblock));
    const id = old?.id ?? (written !== null && !held.has(written) ? written : freeId('taught-', ids, 1));
    ids.push(id);
    held.add(id);
    return draftStatblock(id, statblock, old, laying);
  });
  return [...statblocks, ...stays].sort(bookOrder);
}

/** `readTemplate`: the template the reading took for the book, which its statblocks that name none are keyed for; `pins`: the values the user confirmed. */
export function mergeTeaching(draft: BookDraft, read: readonly ReadStatblock[], readTemplate: string | null, adopt = false, pins: readonly Pin[] = []): BookDraft {
  const adopting = adopt && readTemplate !== null;
  // A template made from the book stands for the one the reading took.
  const main = adopting || draft.createMode === 'new' ? readTemplate : draft.templateId;
  const merged = laidOver(draft, read, {
    fields: (old, now) => keptFields(old, now.fields, pins),
    accepted: (old) => old.accepted,
    templateId: (now, old) => (old && !adopting ? old.templateId : keyedFor(now, readTemplate, main)),
  });
  const templated = adopting ? { templateId: readTemplate, createMode: draft.createMode === 'with' ? 'with' : 'extended' } as const : { templateId: draft.templateId, createMode: draft.createMode };
  const same = JSON.stringify(merged) === JSON.stringify(draft.statblocks) && templated.templateId === draft.templateId && templated.createMode === draft.createMode;
  return same ? draft : { ...draft, ...templated, statblocks: merged };
}

/**
 * A reading of a book by its own print laid over the draft: every statblock names the template of its kind, which the
 * reading made anew, and a doubt accepted on a value that is read otherwise now stands again.
 */
export function mergeOwn(draft: BookDraft, found: readonly ReadStatblock[], read: BookSchema): BookDraft {
  const merged = laidOver(draft, found, {
    fields: (old, now) => editedOver(old, now.fields),
    accepted: (old, now) => old.accepted?.filter((flag) => old.doubts.find((doubt) => doubt.flag === flag)?.paths.every((path) => sameValue(valueAt(old.read, path), valueAt(now.fields, path))) === true),
    templateId: (now) => now.templateId ?? null,
  });
  const held = [...merged.map(({ templateId, fields }) => ({ templateId: templateId ?? '', fields })), ...draft.saved.flatMap(({ base }) => (base ? [{ templateId: String(base[TEMPLATE_KEY]), fields: base }] : []))];
  const schema = { ...read, templates: showingHeld(read.templates, draft.schema?.templates ?? [], held, steadyRandom()) };
  const known = new Set(schema.templates.map((template) => template.id));
  const statblocks = merged.map((statblock) => (statblock.templateId !== null && known.has(statblock.templateId) ? statblock : { ...statblock, templateId: schema.templates[0]?.id ?? null }));
  const same = JSON.stringify([statblocks, schema]) === JSON.stringify([draft.statblocks, draft.schema]);
  return same ? draft : { ...draft, templateId: null, createMode: 'new', schema, statblocks };
}
