/**
 * The uses an ability carries itself ("Action Surge", once per short rest), where its list's shape
 * lets it (`EntryShape.counters`): in the note the ability's own `counter: { max, used, reset, regain }`,
 * read as a row of a Counters field named after the ability. Pure.
 */

import type { EntryShape, FieldValue, TemplateField } from '../model/templateTypes';
import { isRegainFormula } from './counterRegain';
import { readCounterRow, shownCounterRows, usedAfterPress, withCountersUsed, type CounterPress, type CounterRow } from './counterValues';
import { keyedEntryItems } from './entryKeys';
import { entryName } from './entryValues';
import { isPlainRecord } from './fieldValueOf';

/** The key an ability keeps its uses under. */
export const ENTRY_COUNTER_KEY = 'counter';

/** The uses an ability carries, or null where its list has none, it has none, or what it holds is no counter. */
export function entryCounter(item: FieldValue | undefined, shape: EntryShape | undefined): CounterRow | null {
  if (shape?.counters !== true || !isPlainRecord(item)) return null;
  const held = item[ENTRY_COUNTER_KEY];
  const row = isPlainRecord(held) ? readCounterRow({ ...held, name: entryName(item, shape) ?? '' }) : null;
  return row !== null && row.max > 0 && (row.regain === null || isRegainFormula(row.regain)) ? row : null;
}

/** An ability with other uses, or without any (null); everything else its counter holds stays. */
export function withEntryCounter(item: FieldValue, counter: Pick<CounterRow, 'max' | 'used' | 'reset'> | null): FieldValue {
  if (!isPlainRecord(item)) return item;
  const { [ENTRY_COUNTER_KEY]: held, ...rest } = item;
  if (counter === null) return rest;
  const kept = isPlainRecord(held) ? Object.entries(held).filter(([key]) => !['max', 'used', 'reset'].includes(key)) : [];
  const { max, used, reset } = counter;
  const next = { max, used: Math.max(0, Math.min(max, used)), ...(reset !== null && { reset }), ...Object.fromEntries(kept) };
  return Object.fromEntries([...Object.entries(item).map(([key, value]) => [key, key === ENTRY_COUNTER_KEY ? next : value]), ...(held === undefined ? [[ENTRY_COUNTER_KEY, next]] : [])]) as FieldValue;
}

/** An ability with so many of its uses spent; nothing else of its counter is written again. */
export function withEntryUsed(item: FieldValue, used: number): FieldValue {
  if (!isPlainRecord(item) || !isPlainRecord(item[ENTRY_COUNTER_KEY])) return item;
  return { ...item, [ENTRY_COUNTER_KEY]: { ...item[ENTRY_COUNTER_KEY], used } } as FieldValue;
}

/** A list with a press on the pips of the ability `key` names (`keyedEntryItems`); null where it is gone, carries no uses, or nothing changes. */
export function withEntryPressed(field: Pick<TemplateField, 'entry'>, value: FieldValue | undefined, key: string, press: CounterPress): FieldValue | null {
  const found = keyedEntryItems(value).find((entry) => entry.key === key);
  const row = found === undefined ? null : entryCounter(found.item, field.entry);
  if (found === undefined || row === null) return null;
  const used = Math.max(0, Math.min(row.max, usedAfterPress(row, press)));
  if (used === row.used) return null;
  const item = withEntryUsed(found.item, used);
  return Array.isArray(value) ? value.map((held, at) => (at === found.index ? item : held)) : item;
}

/** Whether a field holds rows of limited uses: a Counters field, or a list whose abilities may carry their own. */
export const holdsCounters = (field: Pick<TemplateField, 'type' | 'entry'>): boolean => field.type === 'counters' || (field.type === 'entries' && field.entry?.counters === true);

const itemsOf = (value: FieldValue | undefined): readonly FieldValue[] => (Array.isArray(value) ? value : value === undefined || value === null ? [] : [value]);

/** The rows of limited uses a field holds: a Counters field's as its card shows them, a list's one per ability that carries uses; null where the value is no such list. */
export function counterRowsOf(field: TemplateField, value: FieldValue | undefined): CounterRow[] | null {
  if (field.type !== 'entries') return shownCounterRows(field, value);
  return itemsOf(value).flatMap((item) => entryCounter(item, field.entry) ?? []);
}

/** The value with each row of `counterRowsOf` at the uses `uses` names for it; null where they name another number of rows. */
export function withCounterRowsUsed(field: TemplateField, value: FieldValue | undefined, uses: readonly number[]): FieldValue | null {
  if (field.type !== 'entries') return withCountersUsed(field, value, uses);
  if (counterRowsOf(field, value)?.length !== uses.length) return null;
  let at = 0;
  const items = itemsOf(value).map((item) => {
    const row = entryCounter(item, field.entry);
    const used = row === null ? undefined : uses[at++];
    return row === null || used === undefined || used === row.used ? item : withEntryUsed(item, Math.max(0, Math.min(row.max, used)));
  });
  return Array.isArray(value) ? items : items[0] ?? null;
}
