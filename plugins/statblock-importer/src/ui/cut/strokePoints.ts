import type { CutMark } from '../../cutOut/cutChoice';
import { simplified } from '../../tokens/figureOutline';

/** How far a kept stroke may leave the one drawn, by its radius: too little to see, and a long stroke is a few dozen points. */
const TOLERANCE = 0.06;

/** A stroke as the draft keeps it: its points in tenths of a page point, without those on the way between others. */
export function keptStroke({ keep, radius, points }: CutMark): CutMark {
  const pairs = Array.from({ length: points.length / 2 }, (_, at): readonly [number, number] => [points[at * 2]!, points[at * 2 + 1]!]);
  const tenths = (value: number): number => Math.round(value * 10) / 10;
  return { keep, radius: Math.max(0.1, tenths(radius)), points: simplified(pairs, radius * TOLERANCE).flatMap(([x, y]) => [tenths(x), tenths(y)]) };
}
