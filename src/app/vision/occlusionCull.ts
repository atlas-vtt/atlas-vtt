import type { Point } from '../types/visionTypes';

/** Slices of the turn the depth is kept for. */
const SLICES = 2048;
/** Below this many walls in reach, sweeping them all costs less than sorting out the hidden ones. */
const WORTH_CULLING = 96;
/** How much farther (relatively) than what hides it a wall must lie: far more than any rounding here. */
const SLACK = 1e-6;
/** How far inside a slice's sides (in slices) a wall must reach to count as covering it. */
const SIDE_SLACK = 1e-6;

/** Per slice, how far from the origin everything in it is certainly hidden. */
const depth = new Float64Array(SLICES);
/** The direction of each slice's first side. */
const sideX = new Float64Array(SLICES + 1), sideY = new Float64Array(SLICES + 1);
for (let i = 0; i <= SLICES; i++) {
  const turn = (4 * i) / SLICES;
  const dx = turn <= 2 ? 1 - turn : turn - 3;
  const dy = turn <= 1 ? turn : turn <= 3 ? 2 - turn : turn - 4;
  sideX[i] = dx;
  sideY[i] = dy;
}

/** Where the direction (dx, dy) lies in the turn, in slices: it grows with the bearing, without a trigonometric function. */
function sliceOf(dx: number, dy: number): number {
  const p = dx / (Math.abs(dx) + Math.abs(dy));
  return ((dy >= 0 ? 1 - p : 3 + p) * SLICES) / 4;
}

let from = new Float64Array(0), to = new Float64Array(0);

/**
 * Leaves in the first places of `reach` those of its `count` walls that `origin` may see, in
 * their order, and returns how many. A wall goes only when, over every slice of the turn it
 * touches, one other wall spans the whole slice nearer than the nearest point of the wall: no
 * ray towards any part of it gets there. In doubt a wall stays, so this never opens a gap; it
 * only says for which walls the sweep need not ask.
 */
export function withoutHiddenWalls(origin: Point, coords: Float64Array, reach: Int32Array, count: number): number {
  if (count < WORTH_CULLING) return count;
  if (from.length < count) { from = new Float64Array(count * 2); to = new Float64Array(count * 2); }
  depth.fill(Infinity);
  for (let k = 0; k < count; k++) {
    const at = reach[k]! * 4;
    const ax = coords[at]! - origin.x, ay = coords[at + 1]! - origin.y, bx = coords[at + 2]! - origin.x, by = coords[at + 3]! - origin.y;
    const a = sliceOf(ax, ay), b = sliceOf(bx, by);
    // The origin on an end of the wall, or on the wall itself: it hides nothing and is never hidden.
    if (!(Math.abs(ax * by - ay * bx) > 1e-9)) { from[k] = a === b ? a : NaN; to[k] = from[k]!; continue; }
    const lo = Math.min(a, b), hi = Math.max(a, b);
    // Past half the turn the wall lies across its start: it runs from `hi` over the start to `lo`.
    const start = hi - lo > SLICES / 2 ? hi : lo, end = hi - lo > SLICES / 2 ? lo + SLICES : hi;
    from[k] = start;
    to[k] = end;
    const ex = bx - ax, ey = by - ay, area = ax * ey - ay * ex;
    const last = Math.floor(end - SIDE_SLACK);
    let slice = Math.ceil(start + SIDE_SLACK);
    if (slice >= last) continue;
    let near = sideAt(slice, area, ex, ey);
    for (; slice < last; slice++) {
      const far = sideAt(slice + 1, area, ex, ey);
      const i = slice % SLICES, reached = Math.max(near, far);
      if (reached < depth[i]!) depth[i] = reached;
      near = far;
    }
  }
  let kept = 0;
  for (let k = 0; k < count; k++) {
    const wall = reach[k]!;
    if (!hidden(origin, coords, wall, from[k]!, to[k]!)) reach[kept++] = wall;
  }
  return kept;
}

/** How far along the slice side `i` the wall's line lies. */
function sideAt(i: number, area: number, ex: number, ey: number): number {
  const s = i % SLICES, dx = sideX[s]!, dy = sideY[s]!;
  const t = area / (dx * ey - dy * ex);
  return t > 0 ? t * Math.hypot(dx, dy) : Infinity;
}

function hidden(origin: Point, coords: Float64Array, wall: number, start: number, end: number): boolean {
  if (!(end >= start)) return false;
  const at = wall * 4;
  const ax = coords[at]! - origin.x, ay = coords[at + 1]! - origin.y, ex = coords[at + 2]! - coords[at]!, ey = coords[at + 3]! - coords[at + 1]!;
  const length = ex * ex + ey * ey;
  const t = length > 0 ? Math.min(1, Math.max(0, -(ax * ex + ay * ey) / length)) : 0;
  const nearest = Math.hypot(ax + ex * t, ay + ey * t) * (1 - SLACK);
  const last = Math.floor(end + SIDE_SLACK);
  // A slice more on either side where an end lies on a slice's side: its ray may fall in either.
  for (let slice = Math.floor(start - SIDE_SLACK); slice <= last; slice++) if (!(depth[(slice + SLICES) % SLICES]! < nearest)) return false;
  return true;
}
