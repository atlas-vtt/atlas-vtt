import type { FieldType } from '../../src/atlasModel/statblocks/model/templateTypes';
import { norm } from '../../src/detect/textNorm';

/**
 * Whether a value equals the golden one, as the corpus README defines (`lib/align.py: same_value`):
 * whitespace collapsed, `*`/`_` stripped, case kept except for names (the spike's script lowered all
 * case; this harness is stricter); long texts and entry texts
 * match at a similarity of 0.9; entries need the same names in order.
 */

/** A value as text: strings and numbers as they are, anything else as JSON. */
export function asText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return value === undefined || value === null ? '' : JSON.stringify(value);
}

function nv(value: unknown, caseless = false): string {
  if (typeof value === 'number') return String(value);
  const text = norm(asText(value));
  // One golden closes a space after a plus sign that the PDF holds ("(leather + shield)"
  // reads "(leather +shield)" there); both forms count as one.
  return (caseless ? text.toLowerCase() : text).replace(/\+ /g, '+').replace(/[*_]/g, '').replace(/ ,/g, ',').replace(/\s+/g, ' ').replace(/^[ .]+|[ .]+$/g, '');
}

/** 2 × longest common subsequence / total length: close to difflib's ratio for these texts. */
export function similarity(a: string, b: string): number {
  if (a === b) return 1;
  const total = a.length + b.length;
  if (!total) return 1;
  if ((2 * Math.min(a.length, b.length)) / total < 0.9) return (2 * Math.min(a.length, b.length)) / total;
  let previous = new Uint16Array(b.length + 1);
  let current = new Uint16Array(b.length + 1);
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      current[j] = a[i - 1] === b[j - 1] ? (previous[j - 1] ?? 0) + 1 : Math.max(previous[j] ?? 0, current[j - 1] ?? 0);
    }
    [previous, current] = [current, previous];
  }
  return (2 * (previous[b.length] ?? 0)) / total;
}

function entriesSame(golden: unknown[], predicted: unknown): boolean {
  if (!Array.isArray(predicted) || predicted.length !== golden.length) return false;
  return golden.every((item, index) => {
    const mine = predicted[index] as Record<string, unknown> | undefined;
    const truth = item as Record<string, unknown> | undefined;
    if (!mine || !truth) return false;
    const name = (value: unknown): string => nv(value, true).replace(/[:.]+$/, '');
    if (name(truth.name) !== name(mine.name)) return false;
    return similarity(nv(truth.desc ?? truth.text), nv(mine.desc ?? mine.text)) >= 0.9;
  });
}

/** Pairs as one-key records (`[{ wisdom: 3 }]`) or as one record (`{ wisdom: 3 }`), as one sorted text; `''` for anything else. */
function pairsKey(value: unknown): string {
  const records: unknown[] = Array.isArray(value) ? value : value && typeof value === 'object' ? [value] : [];
  return records.flatMap((item) => (item && typeof item === 'object' ? Object.entries(item as Record<string, unknown>).map(([key, number]) => `${key}=${Number(number)}`) : [])).sort().join(',');
}

export function sameValue(golden: unknown, predicted: unknown, type: FieldType, key: string): boolean {
  if (predicted === undefined || predicted === null || predicted === '') return false;
  if (type === 'entries') return Array.isArray(golden) && entriesSame(golden, predicted);
  if (type === 'scores') return Array.isArray(golden) && Array.isArray(predicted) && golden.length === predicted.length && golden.every((value, index) => value === predicted[index]);
  if (type === 'pairs') return pairsKey(golden) === pairsKey(predicted);
  if (key === 'name') return nv(golden, true) === nv(predicted, true);
  const a = nv(golden);
  const b = nv(predicted);
  if (type === 'markdown' || (typeof golden === 'string' && golden.length > 60)) return similarity(a, b) >= 0.9;
  if (type === 'number' || type === 'rating') return a.replace(/,/g, '') === b.replace(/,/g, '');
  return a === b;
}
