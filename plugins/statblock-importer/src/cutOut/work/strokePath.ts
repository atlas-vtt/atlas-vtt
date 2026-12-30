import type { CutMark } from '../cutChoice';
import type { Stroke } from './cutProtocol';
import type { PagePlace } from './squarePlace';

/** A stroke's points lie at most this share of its half width apart, so circles set on them alone draw it whole. */
const APART = 0.5;
/** All strokes of a figure together have this many numbers, or as many as they were drawn with: more than any hand draws, and little to send. */
const MOST_NUMBERS = 180_000;

/**
 * The stroke through `given` (x and y pairs) over an image of `size`, with points between those that lie far apart; one
 * off the image is brought to just where it paints nothing. Where that would be more than `most` numbers, they lie farther apart.
 */
export function strokePath(given: readonly number[], radius: number, size: readonly [number, number], most = MOST_NUMBERS / 2): number[] {
  const points = given.map((value, at) => Math.min(size[at % 2]! + radius + 1, Math.max(-radius - 1, value)));
  const length = (at: number): number => Math.hypot(points[at]! - points[at - 2]!, points[at + 1]! - points[at - 1]!);
  let whole = 0;
  for (let at = 2; at + 1 < points.length; at += 2) whole += length(at);
  const apart = Math.max(1, radius * APART, (whole * 2) / Math.max(1, most - points.length));
  const path = points.slice(0, 2);
  for (let at = 2; at + 1 < points.length; at += 2) {
    const [x0, y0, x1, y1] = [points[at - 2]!, points[at - 1]!, points[at]!, points[at + 1]!];
    const steps = Math.max(1, Math.ceil(length(at) / apart));
    for (let step = 1; step <= steps; step++) path.push(x0 + ((x1 - x0) * step) / steps, y0 + ((y1 - y0) * step) / steps);
  }
  return path;
}

/** The user's strokes in the pixels of `place`. None takes more than half of what those before it left: a stroke added changes no earlier one. */
export function strokesOn(marks: readonly CutMark[], { area, scale }: PagePlace): Stroke[] {
  const size = [(area[2] - area[0]) * scale, (area[3] - area[1]) * scale] as const;
  let left = MOST_NUMBERS;
  return marks.map(({ keep, radius, points }) => {
    const path = strokePath(points.map((each, at) => (each - area[at % 2]!) * scale), radius * scale, size, left / 2);
    left = Math.max(0, left - path.length);
    return { keep, radius: radius * scale, points: path };
  });
}
