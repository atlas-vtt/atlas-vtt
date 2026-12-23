import type { RecordResult } from '../../src/textReader/fill/fillTypes';
import type { GoldenStatblock } from './corpusBooks';
import type { Matched } from './matchGolden';
import { sameValue } from './sameValue';
import type { TemplateFields } from './scoreFields';
import { extraKeys, scoredKeys } from './teachUser';

/**
 * The statblocks a teaching left for the user to check, against the truth: values right, statblocks
 * wholly right (every value right and nothing read that the truth leaves empty), and values wrong
 * without a doubt on their field, which reach a note unchecked. The examples are not counted.
 */

export interface TeachScore {
  statblocks: number;
  whole: number;
  fields: number;
  right: number;
  wrongNoDoubt: number;
}

export function emptyTeachScore(): TeachScore {
  return { statblocks: 0, whole: 0, fields: 0, right: 0, wrongNoDoubt: 0 };
}

export function addScore(into: TeachScore, from: TeachScore): void {
  into.statblocks += from.statblocks;
  into.whole += from.whole;
  into.fields += from.fields;
  into.right += from.right;
  into.wrongNoDoubt += from.wrongNoDoubt;
}

/** Per key: how many values were wrong. */
export type Misses = Map<string, number>;

export function scoreRest(pairs: Matched['pairs'], results: readonly RecordResult[], fieldsOf: (variant: string) => TemplateFields | undefined, examples: ReadonlySet<string>, misses?: Misses): TeachScore {
  const byRecord = new Map(results.map((result) => [result.record, result]));
  const score = emptyTeachScore();
  for (const { golden, record } of pairs) {
    const result = byRecord.get(record.id);
    const fields = fieldsOf(record.variant);
    if (examples.has(record.id) || !result || !fields) continue;
    const wrong = wrongKeys(golden, result, fields);
    const keys = scoredKeys(golden, fields);
    const extras = extraKeys(golden, result);
    score.statblocks++;
    score.fields += keys.length;
    score.right += keys.length - wrong.length;
    if (wrong.length === 0 && extras.length === 0) score.whole++;
    for (const key of [...wrong, ...extras]) {
      const field = result.fields[key];
      if (field?.value !== undefined && field.status === 'ok') score.wrongNoDoubt++;
      misses?.set(key, (misses.get(key) ?? 0) + 1);
    }
  }
  return score;
}

export function wrongKeys(golden: GoldenStatblock, result: RecordResult, fields: TemplateFields): string[] {
  return scoredKeys(golden, fields).filter((key) => {
    const type = fields.get(key)?.type;
    return !type || !sameValue(golden.fields[key], result.fields[key]?.value, type, key);
  });
}

export function pct(part: number, whole: number, digits = 2): string {
  return whole ? `${((100 * part) / whole).toFixed(digits)} %` : '—';
}

export function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  if (!sorted.length) return 0;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] ?? 0 : ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
}
