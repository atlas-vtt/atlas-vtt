import { valueShape } from './valueShape';
import type { RecordReading } from './readingTypes';
import { RARE_SHAPE } from '../../rules/weights';

/**
 * A variant's label vocabulary (§6.5): each distinct label with the records it appears in, sample
 * values, and its usual neighbours (the label before and after it), which the position check of
 * the filling reads.
 */

/** Values kept per label for type fit. */
const SAMPLES = 20;
export const START = '^';
export const END = '$';

export interface LabelStats {
  readonly label: string;
  readonly printed: string;
  records: number;
  readonly samples: string[];
  readonly before: Map<string, number>;
  readonly after: Map<string, number>;
  /** Records where it is a rare label (styled with a colon, not recurring). */
  rare: number;
  /** How often each value shape (`valueShape`) occurs among its values. */
  readonly shapes: Map<string, number>;
}

export function labelVocabulary(readings: readonly RecordReading[]): Map<string, LabelStats> {
  const vocabulary = new Map<string, LabelStats>();
  for (const reading of readings) {
    const seen = new Set<string>();
    reading.pairs.forEach((pair, index) => {
      const stats = vocabulary.get(pair.label) ?? { label: pair.label, printed: pair.printed, records: 0, samples: [], before: new Map<string, number>(), after: new Map<string, number>(), rare: 0, shapes: new Map<string, number>() };
      if (!seen.has(pair.label)) {
        stats.records++;
        if (pair.rare) stats.rare++;
        seen.add(pair.label);
      }
      if (stats.samples.length < SAMPLES && pair.value) stats.samples.push(pair.value);
      const shape = valueShape(pair.value);
      stats.shapes.set(shape, (stats.shapes.get(shape) ?? 0) + 1);
      const before = reading.pairs[index - 1]?.label ?? START;
      const after = reading.pairs[index + 1]?.label ?? END;
      stats.before.set(before, (stats.before.get(before) ?? 0) + 1);
      stats.after.set(after, (stats.after.get(after) ?? 0) + 1);
      vocabulary.set(pair.label, stats);
    });
  }
  return vocabulary;
}

function modal(counts: ReadonlyMap<string, number>): string | null {
  let best: string | null = null;
  let bestCount = 0;
  for (const [key, count] of counts) if (count > bestCount) [best, bestCount] = [key, count];
  return best;
}

/** The label sits where the book usually puts it: its neighbour before or after is the usual one. */
export function usualPlace(stats: LabelStats | undefined, before: string, after: string): boolean {
  if (!stats) return false;
  return modal(stats.before) === before || modal(stats.after) === after;
}

/** The value is shaped like the label's values elsewhere in the book. */
export function usualShape(stats: LabelStats | undefined, value: string): boolean {
  if (!stats) return false;
  const total = [...stats.shapes.values()].reduce((sum, count) => sum + count, 0);
  return (stats.shapes.get(valueShape(value)) ?? 0) >= Math.max(2, RARE_SHAPE * total);
}
