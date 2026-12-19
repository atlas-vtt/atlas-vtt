import type { StatRecord } from '../../../detect/detectTypes';

/**
 * The detected kind of statblock to ask the user about next, by one of its records. A boxed
 * statblock teaches only the kinds that read like its own, while detection often sets one Book's
 * statblocks in several kinds; the others are offered unconfirmed, so each kind the user has
 * neither taught nor answered is asked about once, the kind with the most records first (then the
 * surest), by its surest record.
 */

interface Kind {
  readonly variant: string;
  readonly records: number;
  readonly sure: number;
  readonly best: number;
}

function kindsOf(records: readonly StatRecord[], covered: ReadonlySet<string>): Kind[] {
  const kinds = new Map<string, { records: number; sum: number; best: number }>();
  records.forEach((record, index) => {
    if (covered.has(record.variant)) return;
    const kind = kinds.get(record.variant);
    if (!kind) kinds.set(record.variant, { records: 1, sum: record.detection.score, best: index });
    else {
      kind.records++;
      kind.sum += record.detection.score;
      if (record.detection.score > (records[kind.best]?.detection.score ?? 0)) kind.best = index;
    }
  });
  return [...kinds].map(([variant, kind]) => ({ variant, records: kind.records, sure: kind.sum / kind.records, best: kind.best }));
}

/** The index of the record to ask about for the first kind not in `covered`; `null` once every kind is covered. */
export function kindProbe(records: readonly StatRecord[], covered: ReadonlySet<string>): number | null {
  const [first] = kindsOf(records, covered).sort((a, b) => b.records - a.records || b.sure - a.sure || a.best - b.best);
  return first ? first.best : null;
}
