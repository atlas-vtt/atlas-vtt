import { LARGER_LINE_PT, LOOKBACK, NEARLY_ALWAYS, START_PRECISION, START_VOTE_SHARE } from '../rules/thresholds';
import type { BookLine } from './detectTypes';
import { inFlow } from './nameLines';
import type { StatCluster } from './statLines';
import { PARTNER_VOTES } from '../rules/weights';

/**
 * Start styles by vote, anchored on stat clusters (spikes-reading §2, rule 6): each cluster votes
 * once for every name-like look in the lines above it; looks with enough votes and a high enough
 * share of their name-like lines voting are start styles. Of two looks that sit in the same windows
 * the upper one stays. A look that nearly always sits under a larger name-like line (a tier or kind
 * line under the name) hands the start to that line.
 */

const MIN_VOTES = 3;

/** For each cluster: the nearest name-like line of each look above it. */
export type Window = ReadonlyMap<string, number>;

export interface StyleVote {
  readonly look: string;
  readonly votes: number;
  readonly precision: number;
}

export interface StartStyles {
  /** Every look that got votes, most first: shown when a GM asks why a line starts a record. */
  readonly votes: readonly StyleVote[];
  /** Start looks, best first; a promoted look starts at the larger line above it. */
  readonly ranked: readonly string[];
  readonly promoted: ReadonlySet<string>;
  readonly windows: readonly Window[];
  readonly reasons: readonly string[];
}

export function windowsOf(lines: readonly BookLine[], clusters: readonly StatCluster[], inCluster: ReadonlySet<number>, isName: (line: BookLine) => boolean): Window[] {
  return clusters.map((cluster) => {
    const first = lines[cluster.lines[0] ?? 0];
    const window = new Map<string, number>();
    if (!first) return window;
    let looked = 0;
    for (let j = first.index - 1; j >= 0 && looked < LOOKBACK; j--) {
      const line = lines[j];
      if (!line || line.page !== first.page) break;
      if (!inFlow(first, line)) continue;
      if (inCluster.has(j)) break;
      looked++;
      if (isName(line) && !window.has(line.look)) window.set(line.look, j);
    }
    return window;
  });
}

function largerAbove(lines: readonly BookLine[], window: Window, look: string): number | null {
  const at = window.get(look);
  const line = at === undefined ? undefined : lines[at];
  if (!line) return null;
  let best: number | null = null;
  for (const index of window.values()) {
    const other = lines[index];
    if (other && index < line.index && other.size > line.size + LARGER_LINE_PT && (best === null || index > best)) best = index;
  }
  return best;
}

export function startStyles(lines: readonly BookLine[], windows: readonly Window[], nameLinesOnClusterPages: ReadonlyMap<string, number>): StartStyles {
  const votes = new Map<string, number>();
  for (const window of windows) for (const look of window.keys()) votes.set(look, (votes.get(look) ?? 0) + 1);
  const minVotes = Math.max(MIN_VOTES, START_VOTE_SHARE * windows.length);
  const reasons: string[] = [];
  const candidates = [...votes]
    .filter(([look, count]) => count >= minVotes && count / Math.max(1, nameLinesOnClusterPages.get(look) ?? 0) >= START_PRECISION)
    .sort((a, b) => b[1] - a[1])
    .map(([look]) => look);
  const kept = new Set(candidates);
  for (const a of candidates) {
    for (const b of candidates) {
      if (a === b || !kept.has(a) || !kept.has(b)) continue;
      const shared = windows.filter((window) => window.has(a) && window.has(b));
      const small = Math.min(votes.get(a) ?? 0, votes.get(b) ?? 0);
      if (!small || shared.length < NEARLY_ALWAYS * small) continue;
      const aAbove = shared.filter((window) => (window.get(a) ?? 0) < (window.get(b) ?? 0)).length;
      if (aAbove >= NEARLY_ALWAYS * shared.length && (votes.get(b) ?? 0) <= (votes.get(a) ?? 0) * PARTNER_VOTES) {
        kept.delete(b);
        reasons.push(`${b} sits under ${a} in ${aAbove} of ${shared.length} records, so ${a} starts them.`);
      }
    }
  }
  const promoted = new Set<string>();
  for (const look of kept) {
    const holding = windows.filter((window) => window.has(look));
    const hits = holding.filter((window) => largerAbove(lines, window, look) !== null).length;
    if (holding.length >= MIN_VOTES && hits >= NEARLY_ALWAYS * holding.length) {
      promoted.add(look);
      reasons.push(`${look} sits under a larger line in ${hits} of ${holding.length} records: the larger line is the name.`);
    }
  }
  const table = [...votes].map(([look, count]) => ({ look, votes: count, precision: count / Math.max(1, nameLinesOnClusterPages.get(look) ?? 0) }))
    .sort((a, b) => b.votes - a.votes);
  return { votes: table, ranked: candidates.filter((look) => kept.has(look)), promoted, windows, reasons };
}

/**
 * The line that starts the record of a cluster: the nearest line above it of a start look (a
 * page title or a group heading higher up is no name when a name sits between), or, for a look that
 * hands its start on, the larger line above it.
 */
export function startOf(lines: readonly BookLine[], styles: StartStyles, window: Window): number | null {
  let best: number | null = null;
  for (const look of styles.ranked) {
    const at = window.get(look);
    if (at === undefined) continue;
    const start = styles.promoted.has(look) ? largerAbove(lines, window, look) ?? at : at;
    if (best === null || start > best) best = start;
  }
  return best;
}
