/**
 * An outline of straight edges between corners, every corner rounded by one radius: outward where the outline turns out
 * (convex), inward where it turns in (concave), each by no more than half of either edge it joins, so a short edge gets
 * smaller arcs and never a kink. Pure; the corners go clockwise on a page whose y grows downward.
 */

export type Point = readonly [number, number];

/** A corner of the outline as drawn: where its edges meet, the radius it got, and which way it turns. */
export interface Corner {
  readonly at: Point;
  readonly radius: number;
  readonly convex: boolean;
}

/** Smaller than this, in page points, an arc is drawn as the corner it rounds: it would not be seen. */
const LEAST_RADIUS = 0.2;
/** Straight steps an arc is cut into for a press and for an area: off the arc by under 2 % of its radius. */
const ARC_STEPS = 6;
/** The quarter turn's steps, the same for every arc. */
const TURNS = Array.from({ length: ARC_STEPS + 1 }, (_, step): Point => [Math.cos((step / ARC_STEPS) * (Math.PI / 2)), Math.sin((step / ARC_STEPS) * (Math.PI / 2))]);

const round = (value: number): number => Math.round(value * 1000) / 1000;

function unit(from: Point, to: Point): Point {
  const length = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1;
  return [(to[0] - from[0]) / length, (to[1] - from[1]) / length];
}

/** The square a corner's arc of `reach` lies in, between its two edges. */
function squareAt(point: Point, before: Point, after: Point, reach: number): readonly [number, number, number, number] {
  const back = unit(point, before);
  const on = unit(point, after);
  const xs = [point[0], point[0] + (back[0] + on[0]) * reach];
  const ys = [point[1], point[1] + (back[1] + on[1]) * reach];
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

/**
 * The path, its corners and its outline in straight steps, of `points` with every corner rounded by up to `radius`. A
 * corner turned in rounds into the space beyond it; where `taken` says something else stands in that square, it stays
 * square.
 */
export function roundedOutline(points: readonly Point[], radius: number, taken: (square: readonly [number, number, number, number]) => boolean = () => false): { readonly path: string; readonly outline: Point[]; readonly corners: Corner[] } {
  const count = points.length;
  const corners: Corner[] = [];
  const outline: Point[] = [];
  const parts: string[] = [];
  for (let at = 0; at < count; at++) {
    const point = points[at] ?? [0, 0];
    const before = points[(at - 1 + count) % count] ?? point;
    const after = points[(at + 1) % count] ?? point;
    const reach = Math.min(radius, Math.hypot(point[0] - before[0], point[1] - before[1]) / 2, Math.hypot(after[0] - point[0], after[1] - point[1]) / 2);
    // Clockwise with y downward: a turn to the right is a corner that turns out.
    const convex = (point[0] - before[0]) * (after[1] - point[1]) - (point[1] - before[1]) * (after[0] - point[0]) > 0;
    const corner = reach >= LEAST_RADIUS && (convex || !taken(squareAt(point, before, after, reach))) ? reach : 0;
    corners.push({ at: point, radius: corner, convex });
    if (corner === 0) {
      parts.push(`${parts.length === 0 ? 'M' : 'L'}${round(point[0])} ${round(point[1])}`);
      outline.push(point);
      continue;
    }
    const back = unit(point, before);
    const on = unit(point, after);
    const start: Point = [point[0] + back[0] * corner, point[1] + back[1] * corner];
    const end: Point = [point[0] + on[0] * corner, point[1] + on[1] * corner];
    parts.push(`${parts.length === 0 ? 'M' : 'L'}${round(start[0])} ${round(start[1])}`, `A${round(corner)} ${round(corner)} 0 0 ${convex ? 1 : 0} ${round(end[0])} ${round(end[1])}`);
    // The arc's centre stands a radius in from both edges; the arc runs from the edge before to the edge after.
    const centre: Point = [point[0] + (back[0] + on[0]) * corner, point[1] + (back[1] + on[1]) * corner];
    for (const [cos, sin] of TURNS) outline.push([centre[0] - corner * (cos * on[0] + sin * back[0]), centre[1] - corner * (cos * on[1] + sin * back[1])]);
  }
  return { path: `${parts.join('')}Z`, outline, corners };
}
