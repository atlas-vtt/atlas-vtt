import { BESIDE_MIN_COUNT, BESIDE_SHARE, CLUSTER_GAP, LABEL_MIN_COUNT, LOOKBACK } from '../rules/thresholds';
import type { BookLine } from './detectTypes';
import { besideWords, leadLabels } from './labelCandidates';

/**
 * Book-level recurring labels and the stat lines they make (spikes-reading §2, rules 4 and 5): a
 * styled label recurs on two pages or more, a word beside numbers recurs and sits beside a number
 * in most of its occurrences. A stat line holds a styled label, two beside-number labels, or one
 * in a short line ("give hardier ones 6 HP" is prose). Clusters are runs of stat lines.
 */

/** The pages a label must stand on to be learned. */
export const MIN_PAGES = 2;
/** A line with one beside-number label and at most this many words is a stat line. */
const SHORT_STAT_WORDS = 8;

export interface LineLabels {
  /** Recurring labels of each line (indices as the stream), empty where it holds none. */
  readonly labels: readonly (readonly string[])[];
  readonly lead: ReadonlySet<string>;
  readonly beside: ReadonlySet<string>;
}

function countByPage(lines: readonly BookLine[], keysOf: (line: BookLine) => readonly string[]): Map<string, { count: number; pages: Set<number> }> {
  const counts = new Map<string, { count: number; pages: Set<number> }>();
  for (const line of lines) {
    for (const key of new Set(keysOf(line))) {
      const entry = counts.get(key) ?? { count: 0, pages: new Set<number>() };
      entry.count++;
      entry.pages.add(line.page);
      counts.set(key, entry);
    }
  }
  return counts;
}

/** The pages a label must stand on to be learned in `lines`: `MIN_PAGES`, or the one a book of one page has. */
function pagesToLearn(lines: readonly BookLine[]): number {
  return Math.min(MIN_PAGES, new Set(lines.map((line) => line.page)).size);
}

/** `minCount` scales down for a short document whose labels occur only a few times (the Homebrew Kit). */
export function recurringLabels(lines: readonly BookLine[], minCount = LABEL_MIN_COUNT): LineLabels {
  const leads = lines.map((line) => leadLabels(line));
  const besides = lines.map((line) => besideWords(line.text));
  const leadCounts = countByPage(lines, (line) => leads[line.index] ?? []);
  const pages = pagesToLearn(lines);
  const lead = new Set([...leadCounts].filter(([, entry]) => entry.count >= minCount && entry.pages.size >= pages).map(([key]) => key));
  const words = new Map<string, number>();
  for (const line of lines) for (const word of line.text.toLowerCase().match(/[a-z]{1,12}/g) ?? []) words.set(word, (words.get(word) ?? 0) + 1);
  const besideCounts = countByPage(lines, (line) => besides[line.index] ?? []);
  const besideMin = Math.max(minCount, Math.min(BESIDE_MIN_COUNT, minCount * 3));
  const beside = new Set([...besideCounts]
    .filter(([word, entry]) => entry.count >= besideMin && entry.pages.size >= pages && entry.count / Math.max(1, words.get(word) ?? 0) >= BESIDE_SHARE)
    .map(([word]) => word));
  const labels = lines.map((line) => {
    const own = (leads[line.index] ?? []).filter((key) => lead.has(key));
    const near = [...new Set((besides[line.index] ?? []).filter((word) => beside.has(word)))];
    const words = line.text.split(/\s+/).length;
    if (own.length || near.length >= 2 || (near.length === 1 && words <= SHORT_STAT_WORDS)) return [...new Set([...own, ...near])];
    return [];
  });
  return { labels, lead, beside };
}

export interface StatCluster {
  /** Stream indices of its stat lines. */
  readonly lines: readonly number[];
  readonly labels: ReadonlySet<string>;
}

/** Runs of stat lines with at most `CLUSTER_GAP` other lines between them, on one page or the next. */
export function statClusters(lines: readonly BookLine[], labels: readonly (readonly string[])[], skip: ReadonlySet<number>, minLabels = 2): StatCluster[] {
  const clusters: { lines: number[]; labels: Set<string> }[] = [];
  let current: { lines: number[]; labels: Set<string> } | null = null;
  let gap = 0;
  for (const line of lines) {
    if (skip.has(line.index)) {
      current = null;
      continue;
    }
    const own = labels[line.index] ?? [];
    if (own.length) {
      const last = current ? lines[current.lines[current.lines.length - 1] ?? 0] : undefined;
      if (current && last && gap <= CLUSTER_GAP && line.page - last.page <= 1) {
        current.lines.push(line.index);
        for (const key of own) current.labels.add(key);
      } else {
        current = { lines: [line.index], labels: new Set(own) };
        clusters.push(current);
      }
      gap = 0;
    } else if (current) {
      gap++;
    }
  }
  return clusters.filter((cluster) => cluster.labels.size >= minLabels);
}

/**
 * Splits a cluster where a line set like the name above it sits between its stat lines and the
 * stat lines after it repeat the labels before it: short statblocks that follow each other closely
 * ran into one cluster, and each must vote for its name. A heading inside a statblock ("Actions")
 * is followed by entries, never by the same stat labels again.
 */
export function splitAtNames(lines: readonly BookLine[], clusters: readonly StatCluster[], labels: readonly (readonly string[])[], isName: (line: BookLine) => boolean): StatCluster[] {
  return clusters.flatMap((cluster) => {
    const first = cluster.lines[0] ?? 0;
    const looks = new Set<string>();
    for (let j = first - 1; j >= Math.max(0, first - LOOKBACK); j--) {
      const line = lines[j];
      if (!line || line.page !== lines[first]?.page) break;
      if (isName(line)) looks.add(line.look);
    }
    if (!looks.size) return [cluster];
    const labelsOf = (part: readonly number[]): Set<string> => new Set(part.flatMap((index) => labels[index] ?? []));
    const parts: number[][] = [[]];
    const last = cluster.lines[cluster.lines.length - 1] ?? first;
    for (let j = first; j <= last; j++) {
      const line = lines[j];
      const current = parts[parts.length - 1] ?? [];
      if (line && current.length && looks.has(line.look) && isName(line)) {
        const after = labelsOf(cluster.lines.filter((index) => index > j));
        const shared = [...labelsOf(current)].filter((key) => after.has(key)).length;
        if (shared >= 2) parts.push([]);
      }
      if (cluster.lines.includes(j)) parts[parts.length - 1]?.push(j);
    }
    return parts.filter((part) => part.length).map((part) => ({ lines: part, labels: labelsOf(part) }));
  });
}
