import type { BookLine, StatRecord } from './detectTypes';
import { besideSides, styledRuns } from './labelCandidates';
import { SECOND_INK_SHARE } from '../rules/weights';

/**
 * Book-level facts about labels inside records (spikes-reading §2 rule 4): the inks (font and
 * colour) that hold ≥ 90 % of recurring label runs (other styled runs are values, "None" before
 * "Hoard"), and the side a beside-number label's value sits on, by majority.
 */

/** Only the first lines of a record are looked at for the side: stat lines come first. */
const SIDE_LINES = 30;

function recordLines(record: StatRecord, limit = Infinity): number[] {
  return [...record.nameLines, ...record.lines].slice(0, limit);
}

export function bookSide(lines: readonly BookLine[], records: readonly StatRecord[], beside: ReadonlySet<string>): 'before' | 'after' {
  let before = 0;
  let after = 0;
  for (const record of records) {
    for (const index of recordLines(record, SIDE_LINES)) {
      const counts = besideSides(lines[index]?.text ?? '', beside);
      before += counts.before;
      after += counts.after;
    }
  }
  return before > after ? 'before' : 'after';
}

/**
 * The book's label inks, the main one first: each recurring label counts for the ink it is set in
 * most often, and an ink is kept while its labels occur at least `SECOND_INK_SHARE` as often as the
 * main ink's. One book sets its stat labels in red and its write-up fields in black bold (both
 * kept); "None" before the next label is a value in body type (left out).
 */
export function labelLooks(lines: readonly BookLine[], records: readonly StatRecord[], lead: ReadonlySet<string>): string[] {
  const byKey = new Map<string, Map<string, number>>();
  for (const record of records) {
    for (const index of recordLines(record)) {
      const line = lines[index];
      for (const run of line ? styledRuns(line) : []) {
        if (!lead.has(run.key)) continue;
        const inks = byKey.get(run.key) ?? new Map<string, number>();
        inks.set(run.ink, (inks.get(run.ink) ?? 0) + 1);
        byKey.set(run.key, inks);
      }
    }
  }
  const totals = new Map<string, number>();
  for (const inks of byKey.values()) {
    const [ink, count] = [...inks].sort((a, b) => b[1] - a[1])[0] ?? ['', 0];
    if (ink) totals.set(ink, (totals.get(ink) ?? 0) + count);
  }
  const ranked = [...totals].sort((a, b) => b[1] - a[1]);
  const main = ranked[0]?.[1] ?? 0;
  return ranked.filter(([, count]) => count >= SECOND_INK_SHARE * main).map(([ink]) => ink);
}
