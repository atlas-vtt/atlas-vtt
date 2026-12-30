import type { FieldValue } from '../../atlasModel/statblocks/model/templateTypes';
import { isEmptyValue } from '../../atlasModel/statblocks/values/emptyValue';
import { toFieldValue } from '../../atlasModel/statblocks/values/fieldValueOf';
import type { StatblockFields } from '../scanJobTypes';

/** How a statblock's values differ from what was read, and a sheet's values as field values. Pure. */

/** Two values that say the same: both empty, or alike in every part. */
export function sameValue(a: FieldValue | undefined, b: FieldValue | undefined): boolean {
  if (isEmptyValue(a) && isEmptyValue(b)) return true;
  return JSON.stringify(a) === JSON.stringify(b);
}

export const withoutKeys = (fields: StatblockFields, keys: readonly string[]): StatblockFields => Object.fromEntries(Object.entries(fields).filter(([key]) => !keys.includes(key)));

/** The keys whose values the user changed since the reading. */
export function changedKeys(statblock: { readonly read: StatblockFields; readonly fields: StatblockFields }): string[] {
  if (statblock.read === statblock.fields) return [];
  const keys = new Set([...Object.keys(statblock.read), ...Object.keys(statblock.fields)]);
  return [...keys].filter((key) => !sameValue(statblock.fields[key], statblock.read[key]));
}

/** The values a sheet hands back, each as a field value; one no field can hold is left out. */
export function fieldsOf(values: object): StatblockFields {
  const fields: Record<string, FieldValue> = {};
  const entries: [string, unknown][] = Object.entries(values);
  for (const [key, raw] of entries) {
    const value = toFieldValue(raw);
    if (value !== undefined) fields[key] = value;
  }
  return fields;
}

/** Text that is a plain number, as a sheet stores it as one ("17", "-2"). */
const NUMBER_TEXT = /^-?\d+(?:\.\d+)?$/;

/** A value as it reads: numbers written as text are numbers, and a record's keys are in one order. */
function asRead(value: FieldValue | undefined): unknown {
  if (typeof value === 'string') return NUMBER_TEXT.test(value.trim()) ? Number(value.trim()) : value;
  if (Array.isArray(value)) return value.map(asRead);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, asRead(value[key])]));
}

/**
 * Whether a value still says what was read, in whatever shape Atlas's sheet handed it back: a whole
 * number typed into a rating comes back a number where the reading wrote its text ("17"), and a
 * record may come back with its keys in another order.
 */
export function sameReading(now: FieldValue | undefined, read: FieldValue | undefined): boolean {
  return sameValue(now, read) || JSON.stringify(asRead(now)) === JSON.stringify(asRead(read));
}
