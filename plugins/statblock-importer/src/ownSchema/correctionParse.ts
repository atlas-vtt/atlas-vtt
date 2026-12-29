import { isPlainRecord } from '../atlasModel/statblocks/values/fieldValueOf';
import type { PrintedPlace, SchemaCorrection } from '../bookSchema/schemaTypes';
import { isNumber, listOf, rectOf } from '../store/fileParse';
import type { BoxedStatblock } from '../textReader/teach/boxes/boxTypes';
import type { BookCorrection } from './bookCorrection';
import { TOKEN_FIELDS } from './tokenFields';

/** A correction read back from the teaching's file as untrusted data; `null` for anything else. */

function placeOf(value: unknown): PrintedPlace | null {
  if (!isPlainRecord(value) || !isNumber(value.page) || !Number.isInteger(value.page) || value.page < 0) return null;
  const rects = listOf(value.rects, rectOf);
  return rects && rects.length > 0 ? { page: value.page, rects } : null;
}

function correctionOf(value: unknown): SchemaCorrection | null {
  if (!isPlainRecord(value)) return null;
  const at = placeOf(value.at);
  switch (value.kind) {
    case 'name': case 'entry': case 'joined': case 'printed': return at && { kind: value.kind, at };
    case 'value': {
      const label = typeof value.label === 'string' ? value.label : placeOf(value.label);
      return at && label !== null ? { kind: 'value', at, label } : null;
    }
    case 'role': {
      const role = TOKEN_FIELDS.find((field) => field.role === value.role)?.role;
      return role && (at || value.at === null) ? { kind: 'role', role, at } : null;
    }
    default: return null;
  }
}

export function bookCorrectionOf(value: unknown, statblockOf: (value: unknown) => BoxedStatblock | null): BookCorrection | null {
  if (!isPlainRecord(value) || value.correction === undefined) return null;
  const statblock = statblockOf(value.statblock);
  const correction = correctionOf(value.correction);
  return statblock && correction ? { statblock, correction } : null;
}
