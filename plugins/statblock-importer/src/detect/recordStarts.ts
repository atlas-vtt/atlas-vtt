import { LOOKAHEAD } from '../rules/thresholds';
import type { BookLine } from './detectTypes';
import { inFlow, wrapsName } from './nameLines';
import { startOf, type StartStyles } from './startStyles';
import type { StatCluster } from './statLines';

/**
 * Where records start (spikes-reading §2, rules 6 and 7). Pass 1 takes the start of each stat
 * cluster from the start styles, moving up over the lines of a wrapped name. Pass 2 starts a record
 * at every other name-like line of a start look followed within `LOOKAHEAD` lines by two labels,
 * also inside a cluster that ran on from the record before (the SRD), except a group heading and
 * a wrapped name's second line.
 */

/** A wrapped name has at most this many lines above the line that voted. */
const MAX_NAME_LINES = 3;

export interface RecordStart {
  /** The first line of the name. */
  readonly line: number;
  /** Every line of the name, top to bottom. */
  readonly nameLines: readonly number[];
  readonly labels: ReadonlySet<string>;
  readonly pass: 1 | 2;
}

function nameLinesFrom(lines: readonly BookLine[], index: number, inCluster: ReadonlySet<number>): number[] {
  const names = [index];
  let k = index - 1;
  while (k >= 0 && names.length <= MAX_NAME_LINES) {
    const above = lines[k];
    const below = lines[names[0] ?? index];
    if (!above || !below || inCluster.has(k) || !wrapsName(above, below)) break;
    names.unshift(k);
    k--;
  }
  return names;
}

export function findStarts(
  lines: readonly BookLine[],
  clusters: readonly StatCluster[],
  styles: StartStyles,
  labels: readonly (readonly string[])[],
  inCluster: ReadonlySet<number>,
  isName: (line: BookLine) => boolean,
): RecordStart[] {
  const starts = new Map<number, { nameLines: number[]; labels: Set<string>; pass: 1 | 2 }>();
  clusters.forEach((cluster, index) => {
    const window = styles.windows[index];
    const at = window ? startOf(lines, styles, window) : null;
    if (at === null) return;
    const nameLines = nameLinesFrom(lines, at, inCluster);
    const first = nameLines[0] ?? at;
    const entry = starts.get(first) ?? { nameLines, labels: new Set<string>(), pass: 1 as const };
    for (const key of cluster.labels) entry.labels.add(key);
    starts.set(first, entry);
  });
  // Pass 2 starts only at looks that start records by themselves, never at a look that hands its
  // start to a larger line (a kind line), and never between a record's name and its stat lines.
  const looks = new Set([...starts.keys()].map((index) => lines[index]?.look ?? '').filter((look) => !styles.promoted.has(look)));
  const taken = new Set([...starts.values()].flatMap((entry) => entry.nameLines));
  clusters.forEach((cluster, index) => {
    const window = styles.windows[index];
    const at = window ? startOf(lines, styles, window) : null;
    for (let line = at ?? Infinity; line < (cluster.lines[0] ?? 0); line++) taken.add(line);
  });
  for (const line of lines) {
    if (!looks.has(line.look) || taken.has(line.index) || !isName(line)) continue;
    const previous = lines[line.index - 1];
    if (previous && wrapsName(previous, line)) continue;
    const following: BookLine[] = [];
    for (let j = line.index + 1; j < Math.min(lines.length, line.index + 1 + LOOKAHEAD); j++) {
      const next = lines[j];
      if (!next || next.page !== line.page) break;
      if (!inFlow(line, next)) continue;
      if (j > line.index + 1 && next.look === line.look && isName(next)) break;
      following.push(next);
    }
    const found = new Set(following.flatMap((next) => labels[next.index] ?? []));
    if (found.size < 2) continue;
    const firstLabel = following.find((next) => (labels[next.index] ?? []).length);
    const heading = following.find((next) => looks.has(next.look) && next.look !== line.look && isName(next));
    if (heading && (!firstLabel || heading.index < firstLabel.index)) continue;
    const nameLines = [line.index];
    for (const next of following) {
      const last = lines[nameLines[nameLines.length - 1] ?? line.index];
      if (!last || nameLines.length > MAX_NAME_LINES || !wrapsName(last, next)) break;
      nameLines.push(next.index);
    }
    starts.set(line.index, { nameLines, labels: found, pass: 2 });
    for (const index of nameLines) taken.add(index);
  }
  return [...starts.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([line, entry]) => ({ line, nameLines: entry.nameLines, labels: entry.labels, pass: entry.pass }));
}
