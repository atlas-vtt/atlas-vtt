import type { FieldKey, FieldValue } from '../../atlasModel/statblocks/model/templateTypes';
import { norm } from '../../detect/textNorm';

/** Comparing a reading with what the user confirmed: printed text tidied, numbers as text. */

export function sameText(a: FieldValue | undefined, b: FieldValue | undefined): boolean {
  if (a === undefined || b === undefined || a === null || b === null) return false;
  if (typeof a === 'object' || typeof b === 'object') return JSON.stringify(a) === JSON.stringify(b);
  const left = norm(String(a)).replace(/[*_]/g, '');
  const right = norm(String(b)).replace(/[*_]/g, '');
  return left === right || left.replace(/,/g, '') === right.replace(/,/g, '');
}

/** The confirmed values a line can hold: text and numbers, not lists or entries. */
export function scalarValues(values: Readonly<Record<FieldKey, FieldValue>>): Record<FieldKey, FieldValue> {
  return Object.fromEntries(Object.entries(values).filter(([, value]) => (typeof value === 'string' && value.trim() !== '') || typeof value === 'number'));
}

/** A value as text for comparison: strings and numbers as they are, anything else as JSON. */
export function textOf(value: FieldValue | undefined): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return value === undefined ? '' : JSON.stringify(value);
}
