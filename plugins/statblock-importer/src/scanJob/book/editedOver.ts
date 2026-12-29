import type { FieldValue } from '../../atlasModel/statblocks/model/templateTypes';
import type { StatblockFields } from '../scanJobTypes';
import type { DraftStatblock } from './bookDraft';
import { sameValue } from './fieldChanges';

/**
 * The user's edits laid over a new reading of the same statblock. In a list one entry is edited, not the list: the others
 * take what is read now, so a correction elsewhere in it shows. Pure.
 */

function overList(was: readonly FieldValue[], edited: readonly FieldValue[], now: readonly FieldValue[]): FieldValue[] | null {
  if (was.length !== edited.length) return null;
  const out = [...now];
  for (const [at, value] of edited.entries()) {
    if (sameValue(value, was[at])) continue;
    const place = now.findIndex((item) => sameValue(item, was[at]));
    // The entry edited is read otherwise now: the list stays as the user has it.
    if (place < 0) return null;
    out[place] = value;
  }
  return out;
}

export function editedOver({ read, fields }: Pick<DraftStatblock, 'read' | 'fields'>, now: StatblockFields): StatblockFields {
  const out: Record<string, FieldValue> = { ...now };
  for (const key of new Set([...Object.keys(read), ...Object.keys(fields)])) {
    const [was, edited, next] = [read[key], fields[key], now[key]];
    if (sameValue(edited, was)) continue;
    if (edited === undefined) delete out[key];
    else out[key] = (Array.isArray(was) && Array.isArray(edited) && Array.isArray(next) ? overList(was, edited, next) : null) ?? edited;
  }
  return out;
}
