import type { FieldValue } from '../../atlasModel/statblocks/model/templateTypes';
import { isPlainRecord } from '../../atlasModel/statblocks/values/fieldValueOf';
import type { StatblockFields } from '../scanJobTypes';
import type { DraftStatblock } from './bookDraft';
import { sameValue } from './fieldChanges';

/**
 * The user's edits laid over a new reading of the same statblock. In a list one entry is edited, not the list: the others
 * take what is read now, so a correction elsewhere in it shows. An entry is known by its place in the list, never by
 * saying the same as another. Pure.
 */

type List = readonly FieldValue[];

/** Where each entry of `was` stands in `now`: the longest run of entries both have, in their order. */
function stillThere(was: List, now: List): Map<number, number> {
  const same = (a: number, b: number): boolean => a < was.length && b < now.length && sameValue(was[a], now[b]);
  const longest = Array.from({ length: was.length + 1 }, () => Array.from({ length: now.length + 1 }, () => 0));
  const from = (a: number, b: number): number => longest[a]?.[b] ?? 0;
  for (let a = was.length - 1; a >= 0; a--) for (let b = now.length - 1; b >= 0; b--) longest[a]?.splice(b, 1, same(a, b) ? 1 + from(a + 1, b + 1) : Math.max(from(a + 1, b), from(a, b + 1)));
  const places = new Map<number, number>();
  for (let a = 0, b = 0; a < was.length && b < now.length;) {
    if (same(a, b)) places.set(a++, b++);
    else if (from(a + 1, b) >= from(a, b + 1)) a++;
    else b++;
  }
  return places;
}

/** The place in `now` of the entry `at` of `was`: its own, or the only one left between its neighbours; `null` where it is gone or no longer one entry. */
function placeIn(places: ReadonlyMap<number, number>, at: number, was: List, now: List): number | null {
  const own = places.get(at);
  if (own !== undefined) return own;
  const known = [...places];
  const before = known.findLast(([from]) => from < at) ?? ([-1, -1] as const);
  const after = known.find(([from]) => from > at) ?? ([was.length, now.length] as const);
  return after[0] - before[0] === 2 && after[1] - before[1] === 2 ? before[1] + 1 : null;
}

const isScore = (value: FieldValue): boolean => value === null || typeof value === 'number' || (typeof value === 'string' && !/\p{L}/u.test(value));

function overList(was: List, edited: List, now: List): FieldValue[] | null {
  if (was.length !== edited.length) return null;
  // The scores of a table stand in its slots, whatever each says.
  const slots = was.length === now.length && [...was, ...now].every(isScore);
  const places = slots ? new Map(was.map((_, at) => [at, at])) : stillThere(was, now);
  const out = [...now];
  for (const [at, value] of edited.entries()) {
    if (sameValue(value, was[at])) continue;
    const place = placeIn(places, at, was, now);
    // The entry edited is cut otherwise now: the list stays as the user has it.
    if (place === null) return null;
    out[place] = value;
  }
  return out;
}

/** One value of the user's over what is read there now: of a list or of numbers under names each by itself, else theirs. */
function overValue(was: FieldValue | undefined, edited: FieldValue, now: FieldValue | undefined): FieldValue {
  if (Array.isArray(was) && Array.isArray(edited) && Array.isArray(now)) return overList(was, edited, now) ?? edited;
  if (isPlainRecord(was) && isPlainRecord(edited) && isPlainRecord(now)) return editedOver({ read: was, fields: edited }, now);
  return edited;
}

export function editedOver({ read, fields }: Pick<DraftStatblock, 'read' | 'fields'>, now: StatblockFields): StatblockFields {
  const out: Record<string, FieldValue> = { ...now };
  for (const key of new Set([...Object.keys(read), ...Object.keys(fields)])) {
    const [was, edited] = [read[key], fields[key]];
    if (sameValue(edited, was)) continue;
    if (edited === undefined) delete out[key];
    else out[key] = overValue(was, edited, now[key]);
  }
  return out;
}
