import type { BoxedStatblock } from '../../textReader/teach/boxes/boxTypes';
import { statblockOverlap } from '../../textReader/teach/boxes/recordParts';
import type { ReadStatblock, StatblockFields } from '../scanJobTypes';
import type { BookDraft, DraftStatblock } from './bookDraft';
import { bookOrder, freeId } from './draftOrder';
import { sameValue } from './fieldChanges';

/**
 * A new reading of a book a user teaches, laid over its draft. A statblock read again where one of
 * the draft stands (the same first page, sharing at least `SAME_GROUND` of their ground) keeps that
 * one's id and what the user made of it: the values they changed, the doubts they accepted, its art,
 * its tick and its template; the rest is the new reading's. A statblock the new reading brings is
 * added, ticked; one of the draft it no longer finds goes, unless the user worked on it or an import
 * wrote it, which stays. The same reading laid over again changes nothing. A reading for a game system
 * the book was just set to (`adopt`) brings its templates too: the one most of the book was read
 * into becomes the draft's, and each statblock takes the template its kind was read into. Pure.
 */

/** Two statblocks that share this much of their ground are one. */
const SAME_GROUND = 0.5;

/** A draft statblock's frame as the teaching names statblocks: its box, the frame it runs on in, and its further parts. */
export function boxesOf(statblock: Pick<DraftStatblock, 'page' | 'rect' | 'continuation' | 'furtherParts'>): BoxedStatblock {
  const frame = statblock.continuation ? [{ page: statblock.page, rect: statblock.continuation }] : [];
  return { parts: [{ page: statblock.page, rect: statblock.rect }, ...frame, ...(statblock.furtherParts ?? [])] };
}

function edited(statblock: DraftStatblock): string[] {
  const keys = new Set([...Object.keys(statblock.read), ...Object.keys(statblock.fields)]);
  return [...keys].filter((key) => !sameValue(statblock.fields[key], statblock.read[key]));
}

/** A value the user confirmed on a statblock: a new reading keeps it as they confirmed it, as it keeps one they changed. */
export interface Pin {
  readonly statblock: BoxedStatblock;
  readonly key: string;
}

/** The keys of `statblock` the user confirmed: pins on its first page sharing at least `SAME_GROUND` of its ground. */
function pinnedKeys(statblock: DraftStatblock, pins: readonly Pin[]): string[] {
  return pins.filter((pin) => statblockAt([statblock], pin.statblock) !== null).map((pin) => pin.key);
}

/** The draft's statblock a teaching's frame names: on its first page, sharing the most ground and at least `SAME_GROUND`. */
export function statblockAt<T extends DraftStatblock>(statblocks: readonly T[], frame: BoxedStatblock): T | null {
  const page = frame.parts[0]?.page;
  let best: T | null = null;
  let most = SAME_GROUND;
  for (const statblock of statblocks) {
    const ground = statblock.page === page ? statblockOverlap(boxesOf(statblock), frame) : 0;
    if (ground >= most) [best, most] = [statblock, ground];
  }
  return best;
}

/** The values read now, with every value the user changed or confirmed in `before` as they have it, a value they cleared left out. */
function keptFields(before: DraftStatblock, read: StatblockFields, pins: readonly Pin[]): StatblockFields {
  const fields: Record<string, StatblockFields[string]> = { ...read };
  for (const key of new Set([...edited(before), ...pinnedKeys(before, pins)])) {
    const value = before.fields[key];
    if (value === undefined) delete fields[key];
    else fields[key] = value;
  }
  return fields;
}

function worked(statblock: DraftStatblock, draft: BookDraft): boolean {
  const recorded = [...draft.saved, ...draft.library].some((each) => each.of.kind !== 'template' && each.of.id === statblock.id);
  return recorded || statblock.id.startsWith('added-') || statblock.art !== null || statblock.artRemovedInVault === true || (statblock.accepted?.length ?? 0) > 0 || edited(statblock).length > 0;
}

/** The new reading's statblocks each with the draft's statblock it is, the pairs sharing the most ground first. */
function paired(before: readonly DraftStatblock[], read: readonly ReadStatblock[]): Map<number, DraftStatblock> {
  const pairs = read.flatMap((statblock, at) => before.flatMap((old) => {
    const ground = old.page === statblock.page ? statblockOverlap(boxesOf(old), boxesOf(statblock)) : 0;
    return ground >= SAME_GROUND ? [{ at, old, ground }] : [];
  })).sort((a, b) => b.ground - a.ground);
  const out = new Map<number, DraftStatblock>();
  const taken = new Set<DraftStatblock>();
  for (const { at, old } of pairs) {
    if (out.has(at) || taken.has(old)) continue;
    out.set(at, old);
    taken.add(old);
  }
  return out;
}

/**
 * The draft's statblock for `statblock` read now, keyed for `templateId` (`null`: the draft's), with what the user made
 * of `old`, the one it is; its keys in the order a draft file holds them, so one unchanged reads the same.
 */
function draftStatblock(id: string, statblock: ReadStatblock, old: DraftStatblock | null, templateId: string | null, pins: readonly Pin[]): DraftStatblock {
  return {
    id,
    page: statblock.page,
    rect: statblock.rect,
    ...(statblock.continuation ? { continuation: statblock.continuation } : {}),
    ...(statblock.furtherParts ? { furtherParts: statblock.furtherParts } : {}),
    read: statblock.fields,
    fields: old ? keptFields(old, statblock.fields, pins) : statblock.fields,
    doubts: statblock.doubts,
    ...(statblock.regions ? { regions: statblock.regions } : {}),
    ...(old?.accepted ? { accepted: old.accepted } : {}),
    included: old?.included ?? true,
    art: old?.art ?? null,
    ...(old?.artRemovedInVault ? { artRemovedInVault: true } : {}),
    templateId,
    ...(statblock.kind !== undefined ? { kind: statblock.kind } : {}),
  };
}

/** What a reading's statblock is keyed for in the draft: `null` where that is the draft's template (`main`), whichever the reading took for the book (`readTemplate`). */
function keyedFor(statblock: ReadStatblock, readTemplate: string | null, main: string | null): string | null {
  const own = statblock.templateId ?? readTemplate;
  return own === main ? null : own;
}

/** `readTemplate`: the template the reading took for the book, which its statblocks that name none are keyed for; `pins`: the values the user confirmed. */
export function mergeTeaching(draft: BookDraft, read: readonly ReadStatblock[], readTemplate: string | null, adopt = false, pins: readonly Pin[] = []): BookDraft {
  const adopting = adopt && readTemplate !== null;
  // A template made from the book stands for the one the reading took.
  const main = adopting || draft.createMode === 'new' ? readTemplate : draft.templateId;
  const pairs = paired(draft.statblocks, read);
  const kept = new Set(pairs.values());
  const stays = draft.statblocks.filter((statblock) => !kept.has(statblock) && worked(statblock, draft));
  const recorded = [...draft.saved, ...draft.library].flatMap((each) => (each.of.kind === 'template' ? [] : [each.of.id]));
  const ids = [...draft.statblocks.map((statblock) => statblock.id), ...recorded];
  const statblocks = read.map((statblock, at) => {
    const old = pairs.get(at) ?? null;
    const id = old?.id ?? freeId('taught-', ids, 1);
    ids.push(id);
    return draftStatblock(id, statblock, old, old && !adopting ? old.templateId : keyedFor(statblock, readTemplate, main), pins);
  });
  const merged = [...statblocks, ...stays].sort(bookOrder);
  const templated = adopting ? { templateId: readTemplate, createMode: draft.createMode === 'with' ? 'with' : 'extended' } as const : { templateId: draft.templateId, createMode: draft.createMode };
  const same = JSON.stringify(merged) === JSON.stringify(draft.statblocks) && templated.templateId === draft.templateId && templated.createMode === draft.createMode;
  return same ? draft : { ...draft, ...templated, statblocks: merged };
}
