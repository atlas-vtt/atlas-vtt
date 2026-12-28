import type { Point } from '../types/visionTypes';
import type { RayQuery, RayStop } from './gridRays';
import { RAY_OFFSET } from './rayPlan';
import { awayFromSeam, clearOfEdgeOn } from './straightRuns';

/** Rays nearer each other than this (radians) say all there is to say about what lies between them. */
const CLOSE = 2.5 * RAY_OFFSET;
/** Most halvings of the gap between two rays that stop on different walls. */
const MAX_HALVINGS = 12;
const CROSS_EPS = 1e-10;
const TWO_PI = 2 * Math.PI;

/** The rays of a sweep in the order of their angles, `count` of them: angle, direction, how far each reaches and the wall it stops on (−1 at the radius). */
export interface SweptRays {
  angle: Float64Array;
  dx: Float64Array;
  dy: Float64Array;
  reach: Float64Array;
  wall: Int32Array;
  count: number;
}

export function rayBuffers(size: number): SweptRays {
  return { angle: new Float64Array(size), dx: new Float64Array(size), dy: new Float64Array(size), reach: new Float64Array(size), wall: new Int32Array(size), count: 0 };
}

/**
 * The outline through `rays`, with a corner only where it turns: those along one wall are left
 * out, and where two neighbouring rays stop on different walls the outline goes to where the
 * walls cross or leave the radius, which no wall's end tells of; across the ±π seam as well.
 * `stopAt` says where the ray at an angle stops; its answer is read before it is asked again.
 */
export function outlineThrough(query: RayQuery, rays: SweptRays, stopAt: (angle: number, dx: number, dy: number) => RayStop): Point[] {
  const { origin: { x: ox, y: oy }, radius, grid: { coords } } = query;
  const { angle, dx, dy, reach, wall, count } = rays;
  const outline: Point[] = [];
  const push = (x: number, y: number): void => {
    const last = outline[outline.length - 1];
    if (!last || last.x !== x || last.y !== y) outline.push({ x, y });
  };
  const refine = (from: number, a: number, to: number, b: number, halvings: number): void => {
    if (a === b || halvings >= MAX_HALVINGS || to - from <= CLOSE) return;
    const turn = turnBetween(coords, a, b, ox, oy, radius, from, to);
    const middle = turn ?? 0.5 * (from + to);
    const bearing = wrapAngle(middle), cos = Math.cos(bearing), sin = Math.sin(bearing);
    const stop = stopAt(bearing, cos, sin);
    const t = stop.t, w = stop.wall;
    const settled = turn !== null && (w === a || w === b);
    if (!settled) refine(from, a, middle, w, halvings + 1);
    push(ox + cos * t, oy + sin * t);
    if (!settled) refine(middle, w, to, b, halvings + 1);
  };
  for (let i = 0; i < count; i++) {
    const next = i + 1 === count ? 0 : i + 1;
    if (!alongWall(query, rays, i)) push(ox + dx[i]! * reach[i]!, oy + dy[i]! * reach[i]!);
    if (wall[i] !== wall[next]) refine(angle[i]!, wall[i]!, next === 0 ? angle[0]! + TWO_PI : angle[next]!, wall[next]!, 0);
  }
  const first = outline[0], last = outline[outline.length - 1];
  if (outline.length > 1 && first!.x === last!.x && first!.y === last!.y) outline.pop();
  return outline;
}

/** Whether ray `i` and both its neighbours stop on one wall, inside the radius and away from the seam: its corner lies on the line between theirs. */
function alongWall(query: RayQuery, { angle, reach, wall, count }: SweptRays, i: number): boolean {
  const prev = i - 1, next = i + 1, { radius } = query;
  if (prev < 0 || next >= count || wall[i]! < 0 || wall[prev] !== wall[i] || wall[next] !== wall[i]) return false;
  // By the seam a cone's sides may have the very bearing of these corners, and the cut between them needs both ends of the wall there.
  if (Math.abs(angle[i]!) >= Math.PI - 2 * RAY_OFFSET) return false;
  return reach[i]! < radius && reach[prev]! < radius && reach[next]! < radius
    && angle[next]! - angle[prev]! < Math.PI / 2 && awayFromSeam(angle[prev]!, angle[next]!, false) && clearOfEdgeOn(query, angle[prev]!, angle[next]!);
}

/** The bearing between `from` and `to` where the outline passes from wall `a` to wall `b` (−1: the radius): where they cross, or the one leaves the radius. */
function turnBetween(coords: Float64Array, a: number, b: number, ox: number, oy: number, radius: number, from: number, to: number): number | null {
  if (a >= 0 && b >= 0) return crossingAngle(coords, a, b, ox, oy, from, to);
  return circleExitAngle(coords, a >= 0 ? a : b, ox, oy, radius, from, to);
}

/** Maps an unwrapped angle back into (−π, π]. */
function wrapAngle(angle: number): number {
  if (angle > Math.PI) return angle - TWO_PI;
  if (angle < -Math.PI) return angle + TWO_PI;
  return angle;
}

/** Unwraps `angle` into `(aL, aR)` if it lies strictly inside that interval, else null. */
function unwrapInGap(angle: number, aL: number, aR: number): number | null {
  let u = angle;
  if (u <= aL) u += TWO_PI;
  else if (u >= aR) u -= TWO_PI;
  return u > aL + 1e-12 && u < aR - 1e-12 ? u : null;
}

/** Bearing of the intersection of walls `w1` and `w2`, unwrapped into `(aL, aR)`, or null. */
function crossingAngle(coords: Float64Array, w1: number, w2: number, ox: number, oy: number, aL: number, aR: number): number | null {
  const a1 = w1 * 4, b1 = w2 * 4;
  const ax1 = coords[a1]!, ay1 = coords[a1 + 1]!, dx1 = coords[a1 + 2]! - ax1, dy1 = coords[a1 + 3]! - ay1;
  const bx1 = coords[b1]!, by1 = coords[b1 + 1]!, dx2 = coords[b1 + 2]! - bx1, dy2 = coords[b1 + 3]! - by1;
  const denom = dx1 * dy2 - dy1 * dx2;
  if (Math.abs(denom) < CROSS_EPS) return null;
  const t = ((bx1 - ax1) * dy2 - (by1 - ay1) * dx2) / denom;
  const u = ((bx1 - ax1) * dy1 - (by1 - ay1) * dx1) / denom;
  if (t < -1e-6 || t > 1 + 1e-6 || u < -1e-6 || u > 1 + 1e-6) return null;
  return unwrapInGap(Math.atan2(ay1 + t * dy1 - oy, ax1 + t * dx1 - ox), aL, aR);
}

/** Bearing where wall `w` crosses the circle `(ox, oy, radius)`, unwrapped into `(aL, aR)`, or null. */
function circleExitAngle(coords: Float64Array, w: number, ox: number, oy: number, radius: number, aL: number, aR: number): number | null {
  const at = w * 4;
  const x1 = coords[at]! - ox, y1 = coords[at + 1]! - oy;
  const dx = coords[at + 2]! - ox - x1, dy = coords[at + 3]! - oy - y1;
  const a = dx * dx + dy * dy;
  if (a < CROSS_EPS) return null;
  const b = 2 * (x1 * dx + y1 * dy);
  const c = x1 * x1 + y1 * y1 - radius * radius;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return null;
  const s = Math.sqrt(disc);
  for (const u of [(-b - s) / (2 * a), (-b + s) / (2 * a)]) {
    if (u >= -1e-6 && u <= 1 + 1e-6) {
      const hit = unwrapInGap(Math.atan2(y1 + u * dy, x1 + u * dx), aL, aR);
      if (hit !== null) return hit;
    }
  }
  return null;
}
