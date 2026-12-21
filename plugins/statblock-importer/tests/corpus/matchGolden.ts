import type { StatRecord } from '../../src/detect/detectTypes';
import { normKey } from '../../src/detect/textNorm';
import type { GoldenStatblock } from './corpusBooks';

/** Pairs detected records with golden statblocks: same page and touching name boxes, or same page and name. */

function touches(a: readonly number[], b: readonly number[]): boolean {
  const ix = Math.min(a[2] ?? 0, b[2] ?? 0) - Math.max(a[0] ?? 0, b[0] ?? 0);
  const iy = Math.min(a[3] ?? 0, b[3] ?? 0) - Math.max(a[1] ?? 0, b[1] ?? 0);
  return ix > -2 && iy > -2;
}

export interface Matched {
  readonly pairs: readonly { readonly golden: GoldenStatblock; readonly record: StatRecord }[];
  readonly missed: readonly GoldenStatblock[];
  readonly extra: readonly StatRecord[];
}

export function matchGolden(golden: readonly GoldenStatblock[], records: readonly StatRecord[]): Matched {
  const used = new Set<number>();
  const pairs: { golden: GoldenStatblock; record: StatRecord }[] = [];
  const missed: GoldenStatblock[] = [];
  for (const truth of golden) {
    const hit = records.findIndex((record, index) => !used.has(index) && record.anchor.page === truth.page
      && ((truth.nameBbox !== undefined && touches(record.anchor.bbox, truth.nameBbox)) || normKey(record.name) === normKey(truth.name)));
    if (hit < 0) missed.push(truth);
    else {
      used.add(hit);
      const record = records[hit];
      if (record) pairs.push({ golden: truth, record });
    }
  }
  return { pairs, missed, extra: records.filter((_, index) => !used.has(index)) };
}
