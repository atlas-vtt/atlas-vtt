import type { BookAbilityMessage } from '../../protocol/index.ts';
import { fieldPatches } from '../../../statblocks/editor/statblock-pane/valuePatches';
import type { EntryShape, FieldValue, TemplateField } from '../../../statblocks/model/templateTypes';
import { deepEqual, isFieldMap } from '../../../statblocks/notes/listIdentity';
import type { SinglePatch } from '../../../statblocks/notes/patchTypes';
import { entryCounter, withEntryCounter } from '../../../statblocks/values/entryCounters';
import { keyedEntryItems } from '../../../statblocks/values/entryKeys';
import { entryNameKey, entryTextKey, entryTextKeyOf, listedEntryRecord } from '../../../statblocks/values/entryValues';
import type { FieldRead } from '../../../statblocks/values/fieldValues';
import { MAX_ABILITIES } from '../../protocol/index.ts';
import { writtenValue, type CheckedEdit } from './statblockChecks.ts';

/** A list of abilities a player's edit names: its field, and what the note holds of it. */
export interface HeldList {
  readonly field: TemplateField;
  readonly read: FieldRead;
}

/** Whether the note keeps the list as one the writer changes item by item. */
const inPlace = ({ read }: HeldList): boolean => Array.isArray(read.value) && !read.viaFormerKey;

const itemsOf = ({ read }: HeldList): readonly FieldValue[] => (Array.isArray(read.value) ? read.value : keyedEntryItems(read.value).map((entry) => entry.item));
const indexOf = ({ read }: HeldList, key: string): number | undefined => keyedEntryItems(read.value).find((entry) => entry.key === key)?.index;

/** The edit that leaves `list` with `items`, written whole against what the note holds: a list changed meanwhile refuses it. */
const whole = ({ field, read }: HeldList, items: readonly FieldValue[]): CheckedEdit => ({
  patches: fieldPatches(field.key, read, [...items]),
  written: [writtenValue(field.key, read, [...items])],
});

/** An ability as the list it goes to writes it: its name and text under that list's keys, and nothing its own list alone lets it carry. */
function asIn(item: FieldValue, from: EntryShape | undefined, to: EntryShape | undefined): FieldValue {
  const record = Array.isArray(item) ? listedEntryRecord(item, from) : item;
  if (!isFieldMap(record)) return item;
  const renamed = new Map([[entryNameKey(from), entryNameKey(to)], [entryTextKeyOf(record, from), entryTextKey(to)]]);
  const clash = [...renamed].some(([old, key]) => old !== key && Object.hasOwn(record, key));
  return clash ? item : Object.fromEntries(Object.entries(record).map(([key, value]) => [renamed.get(key) ?? key, value]));
}

/** Sets how many uses of an ability are spent; null where it is gone or carries none. */
export function usedAbility(list: HeldList, message: Extract<BookAbilityMessage, { op: 'use' }>): CheckedEdit | null {
  const items = itemsOf(list);
  const at = indexOf(list, message.key);
  const item = at === undefined ? undefined : items[at];
  const row = entryCounter(item, list.field.entry);
  if (at === undefined || item === undefined || row === null || message.used > row.max) return null;
  const next = withEntryCounter(item, { ...row, used: message.used });
  const held = whole(list, items.map((each, index) => (index === at ? next : each)));
  if (!inPlace(list)) return held;
  return { ...held, patches: deepEqual(item, next) ? [] : [{ op: 'set', path: [list.read.key, at], base: item, next }] };
}

/** Puts an ability after another in its own list or in another of the same component; null where either is gone. Both lists go in one write. */
export function movedAbility(from: HeldList, to: HeldList, message: Extract<BookAbilityMessage, { op: 'move' }>): CheckedEdit | null {
  const items = itemsOf(from);
  const at = indexOf(from, message.key);
  const item = at === undefined ? undefined : items[at];
  if (at === undefined || item === undefined || message.after === message.key) return null;
  const after = message.after === null ? -1 : indexOf(to, message.after);
  if (after === undefined) return null;
  const without = items.filter((_, index) => index !== at);
  const others = itemsOf(to);
  const before = after < 0 ? null : others[after] ?? null;
  // The writer finds an item by its content: where the one before it stands twice, the list is written whole
  const placed = before === null || others.filter((other) => deepEqual(other, before)).length === 1;
  if (from.field.key === to.field.key) {
    const place = after > at ? after : after + 1;
    const next = whole(from, [...without.slice(0, place), item, ...without.slice(place)]);
    const alone = items.filter((other) => deepEqual(other, item)).length === 1;
    return placed && alone && inPlace(from) ? { ...next, patches: place === at ? [] : [{ op: 'move', list: from.read.key, item, after: before }] } : next;
  }
  if (others.length >= MAX_ABILITIES) return null;
  const arrived = asIn(item, from.field.entry, to.field.entry);
  const taken = whole(from, without);
  const put = whole(to, [...others.slice(0, after + 1), arrived, ...others.slice(after + 1)]);
  const patches = placed && inPlace(from) && (inPlace(to) || others.length === 0)
    ? [{ op: 'insert' as const, list: to.read.key, after: before, item: arrived }, { op: 'remove' as const, list: from.read.key, item }]
    : [...put.patches, ...taken.patches] as SinglePatch[];
  return { patches: [{ op: 'all', patches }], written: [...put.written, ...taken.written] };
}
