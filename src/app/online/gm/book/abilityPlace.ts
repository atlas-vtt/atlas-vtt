import type { BookAbilityMessage } from '../../protocol/index.ts';
import { fieldPatches } from '../../../statblocks/editor/statblock-pane/valuePatches';
import type { EntryShape, FieldValue, TemplateField } from '../../../statblocks/model/templateTypes';
import { deepEqual, isFieldMap } from '../../../statblocks/notes/listIdentity';
import type { SinglePatch } from '../../../statblocks/notes/patchTypes';
import { entryCounter, withEntryUsed } from '../../../statblocks/values/entryCounters';
import { keyedEntryItems } from '../../../statblocks/values/entryKeys';
import { entryNameKey, entryTextKey, entryTextKeyOf, listedEntryRecord } from '../../../statblocks/values/entryValues';
import type { FieldRead } from '../../../statblocks/values/fieldValues';
import { MAX_ABILITIES } from '../../protocol/index.ts';
import { keyedAbilities, type AbilityNaming } from './shownAbilities.ts';
import { writtenValue, type CheckedEdit } from './statblockChecks.ts';

/** A list of abilities a player's edit names: its field, what the note holds of it, and what its abilities go by. */
export interface HeldList {
  readonly field: TemplateField;
  readonly read: FieldRead;
  /** How the component it stands in names its abilities. */
  readonly naming: AbilityNaming;
}

/** Whether the note keeps the list as one the writer changes item by item. */
const inPlace = ({ read }: HeldList): boolean => Array.isArray(read.value) && !read.viaFormerKey;

export const itemsOf = ({ read }: HeldList): readonly FieldValue[] => (Array.isArray(read.value) ? read.value : keyedEntryItems(read.value).map((entry) => entry.item));
/** Where the ability its player names by `key` stands in the stored list; undefined for none. */
export const placeOf = ({ field, read, naming }: HeldList, key: string): number | undefined => keyedAbilities(read.value, field.entry, naming).find((ability) => ability.key === key)?.index;

/** The edit that leaves `list` with `items`, written whole against what the note holds: a list changed meanwhile refuses it. */
const whole = ({ field, read }: HeldList, items: readonly FieldValue[]): CheckedEdit => ({
  patches: fieldPatches(field.key, read, [...items]),
  written: [writtenValue(field.key, read, [...items])],
});

/** An ability as the list it goes to writes it, its name and text under that list's keys, and those of its keys that are named otherwise there; nothing of it is renamed where a name is taken. */
function asIn(item: FieldValue, from: EntryShape | undefined, to: EntryShape | undefined): { readonly item: FieldValue; readonly renamed: Readonly<Record<string, string>> } {
  const record = Array.isArray(item) ? listedEntryRecord(item, from) : item;
  if (!isFieldMap(record)) return { item, renamed: {} };
  const names = [[entryNameKey(from), entryNameKey(to)], [entryTextKeyOf(record, from), entryTextKey(to)]] as const;
  const renamed = Object.fromEntries(names.filter(([old, key]) => old !== key && Object.hasOwn(record, old)));
  if (Object.values(renamed).some((key) => Object.hasOwn(record, key))) return { item, renamed: {} };
  return { item: Object.fromEntries(Object.entries(record).map(([key, value]) => [renamed[key] ?? key, value])), renamed };
}

/** Sets how many uses of an ability are spent; null where it is gone or carries none. */
export function usedAbility(list: HeldList, message: Extract<BookAbilityMessage, { op: 'use' }>): CheckedEdit | null {
  const items = itemsOf(list);
  const at = placeOf(list, message.key);
  const item = at === undefined ? undefined : items[at];
  const row = entryCounter(item, list.field.entry);
  if (at === undefined || item === undefined || row === null || message.used > row.max) return null;
  const next = withEntryUsed(item, message.used);
  const held = whole(list, items.map((each, index) => (index === at ? next : each)));
  if (!inPlace(list)) return held;
  return { ...held, patches: deepEqual(item, next) ? [] : [{ op: 'set', path: [list.read.key, at], base: item, next }] };
}

/**
 * Puts an ability after another in its own list or in another of the same component; null where
 * either is gone. The note's own lines move, in one act that is refused where the ability or the one
 * before it is another by then.
 */
export function movedAbility(from: HeldList, to: HeldList, message: Extract<BookAbilityMessage, { op: 'move' }>): CheckedEdit | null {
  const items = itemsOf(from);
  const at = placeOf(from, message.key);
  const item = at === undefined ? undefined : items[at];
  const isSameList = from.field.key === to.field.key;
  if (at === undefined || item === undefined || (isSameList && message.after === message.key)) return null;
  const after = message.after === null ? -1 : placeOf(to, message.after);
  if (after === undefined) return null;
  const without = items.filter((_, index) => index !== at);
  const others = itemsOf(to);
  const move = { op: 'move', list: from.read.key, item, at, after: others[after] ?? null, ...(after >= 0 && { afterAt: after }) } as const;
  if (isSameList) {
    const place = after > at ? after : after + 1;
    const next = whole(from, [...without.slice(0, place), item, ...without.slice(place)]);
    return inPlace(from) ? { ...next, patches: place === at ? [] : [move] } : next;
  }
  if (others.length >= MAX_ABILITIES) return null;
  const arrived = asIn(item, from.field.entry, to.field.entry);
  const taken = whole(from, without);
  const put = whole(to, [...others.slice(0, after + 1), arrived.item, ...others.slice(after + 1)]);
  const written = [...put.written, ...taken.written];
  const isEmpty = (to.read.value ?? null) === null && !to.read.viaFormerKey;
  const keepsLines = inPlace(from) && !Array.isArray(item) && (inPlace(to) || isEmpty);
  if (keepsLines) return { patches: [{ ...move, to: to.read.key, renamed: arrived.renamed }], written };
  return { patches: [{ op: 'all', patches: [...put.patches, ...taken.patches] as SinglePatch[] }], written };
}
