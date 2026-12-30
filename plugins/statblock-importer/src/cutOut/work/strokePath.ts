/** A stroke's points lie at most this share of its half width apart, so circles set on them alone draw it whole. */
const APART = 0.5;

/** The stroke through `points` (x and y pairs) over an image of `size`, with points between those that lie far apart; one off the image is brought to just where it paints nothing. */
export function strokePath(given: readonly number[], radius: number, size: readonly [number, number]): number[] {
  const points = given.map((value, at) => Math.min(size[at % 2]! + radius + 1, Math.max(-radius - 1, value)));
  const path = points.slice(0, 2);
  for (let at = 2; at + 1 < points.length; at += 2) {
    const [x0, y0, x1, y1] = [points[at - 2]!, points[at - 1]!, points[at]!, points[at + 1]!];
    const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / Math.max(1, radius * APART)));
    for (let step = 1; step <= steps; step++) path.push(x0 + ((x1 - x0) * step) / steps, y0 + ((y1 - y0) * step) / steps);
  }
  return path;
}
