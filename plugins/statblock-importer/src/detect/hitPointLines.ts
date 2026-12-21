import { NEARLY_ALWAYS } from '../rules/thresholds';
import { HIT_POINT_WORDS } from './meaningWords';

/**
 * A statblock gives its hit points on a stat line (§6.3, statblock or not). Where the records of a
 * kind nearly always name the hit-point label of their usual set, a record of that kind that names
 * it nowhere is a look-alike; where they nearly always print it beside another label of that set on
 * one line ("8 HP, 12 STR, 10 DEX, 9 WIL"), one that names it only alone in running text ("he loses
 * only 2 HP.") is too. Rules examples are set like the statblocks they explain (Cairn 2e's "Combat Is
 * War", "Example") and borrow their labels from the prose; this tells them apart without a word list.
 */

/** A kind needs this many records before what its records usually do says anything. */
export const USUAL_RECORDS = 5;

/** How one record names hit points: not at all, alone on its lines, or beside another label of its kind. */
export type HitPointLine = 'none' | 'alone' | 'with-others';

/** How the record whose own lines hold `labels` (one entry per line) names the hit points of `signature`. */
export function hitPointLine(labels: readonly (readonly string[])[], signature: ReadonlySet<string>): HitPointLine {
  let found: HitPointLine = 'none';
  for (const line of labels) {
    if (!line.some((label) => HIT_POINT_WORDS.has(label) && signature.has(label))) continue;
    if (line.some((label) => !HIT_POINT_WORDS.has(label) && signature.has(label))) return 'with-others';
    found = 'alone';
  }
  return found;
}

/**
 * The members of a kind that do not name hit points the way its records nearly always do, by
 * index into `members`; none where the kind's usual set holds no hit-point label, or it has fewer
 * than `USUAL_RECORDS` records.
 */
export function unusualHitPoints(members: readonly HitPointLine[], signature: readonly string[]): Set<number> {
  const out = new Set<number>();
  if (members.length < USUAL_RECORDS || !signature.some((label) => HIT_POINT_WORDS.has(label))) return out;
  const share = (lines: readonly HitPointLine[]): number => members.filter((line) => lines.includes(line)).length / members.length;
  const wanted: readonly HitPointLine[] = share(['with-others']) >= NEARLY_ALWAYS ? ['with-others'] : share(['with-others', 'alone']) >= NEARLY_ALWAYS ? ['with-others', 'alone'] : [];
  if (!wanted.length) return out;
  members.forEach((line, index) => {
    if (!wanted.includes(line)) out.add(index);
  });
  return out;
}
