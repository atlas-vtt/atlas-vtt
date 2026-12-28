import type { Point } from '../types/visionTypes';
import type { WallChannel, WallSegment } from '../types/wallTypes';
import { endAngleOf, firstHit, rayQuery, type RayQuery, type RayStop } from './gridRays';
import { endHints, isEndHidden, type EndHints } from './hiddenEnds';
import { BOUNDARY_RAYS, RAY_OFFSET, boundaryAngle, rayPlan, type RayPlan } from './rayPlan';
import { awayFromSeam, clearOfEdgeOn, oneWallGap } from './straightRuns';
import { withoutHiddenWalls } from './occlusionCull';
import { placeableNumber, sweepableRadius, wallGridOf } from './wallGrid';

/** The plan's rays: each value's direction, how far its ray reaches and the wall it stops on (−1 at the radius, or not cast). */
interface Rays {
  plan: RayPlan;
  dx: Float64Array;
  dy: Float64Array;
  reach: Float64Array;
  wall: Int32Array;
  /** 1 where the corner lies along the wall its neighbours stop on, so the outline is the same without it. */
  along: Uint8Array;
}

/**
 * The area the full sweep finds (`computeVisibility` without a cone), with a corner only where
 * its outline may turn. Walls certainly hidden behind others (`withoutHiddenWalls`) are left out
 * before their ends are looked at; rays go towards boundary angles and the wall ends the origin
 * can see, and wherever two neighbouring rays stop on different walls with nothing said about
 * what lies between them (`refined`). What a ray meets is always worked out over every wall in
 * reach, so leaving walls out never lets a ray through one. Null where the full sweep must run
 * itself: with a limited wall in reach, or an origin or walls that cannot be placed on a grid
 * (`placeableNumber`), or a radius no walk can end at.
 */
export function culledSweep(origin: Point, radius: number, walls: readonly WallSegment[], channel?: WallChannel): Point[] | null {
  if (!placeableNumber(origin.x) || !placeableNumber(origin.y) || !sweepableRadius(radius)) return null;
  const grid = wallGridOf(walls);
  if (!grid) return null;
  const query = rayQuery(grid, origin, radius, channel);
  if (query.limited) return null;
  query.reachCount = withoutHiddenWalls(origin, grid.coords, grid.scratch.reach, query.reachCount);
  const boundary = Array.from({ length: BOUNDARY_RAYS }, (_, i) => firstHit(query, boundaryAngle(i), radius));
  const plan = planRays(query, endHints(Int32Array.from(boundary, (hit) => hit.wall)));
  const rays = castRays(query, plan, boundary);
  settleRuns(query, rays);
  return corners(query, rays);
}

/** The sweep's angles: the boundary rays, and three at every end in reach, cast or not by whether the end is hidden. */
function planRays(query: RayQuery, hints: EndHints): RayPlan {
  const { grid, origin, reachCount } = query;
  const { scratch, coords, ends } = grid;
  const cast = new Float64Array(2 * reachCount), culled = new Float64Array(2 * reachCount);
  let castCount = 0, culledCount = 0;
  for (let k = 0; k < reachCount; k++) {
    const wall = scratch.reach[k]!;
    for (let slot = wall * 2; slot <= wall * 2 + 1; slot++) {
      const x = coords[slot * 2]!, y = coords[slot * 2 + 1]!;
      if (x === origin.x && y === origin.y) continue;
      const angle = endAngleOf(query, slot), end = ends[slot]!;
      if (scratch.endHidden[end] === 0) scratch.endHidden[end] = isEndHidden(query, x, y, angle, hints) ? 1 : 2;
      if (scratch.endHidden[end] === 1) culled[culledCount++] = angle;
      else cast[castCount++] = angle;
    }
  }
  return rayPlan(cast, castCount, culled, culledCount);
}

/** Every cast value's ray, with the boundary rays already cast. */
function castRays(query: RayQuery, plan: RayPlan, boundary: readonly { t: number; wall: number }[]): Rays {
  const { values, cast, length } = plan;
  const rays: Rays = { plan, dx: new Float64Array(length), dy: new Float64Array(length), reach: new Float64Array(length), wall: new Int32Array(length).fill(-1), along: new Uint8Array(length) };
  let next = 0;
  for (let i = 0; i < length; i++) {
    const angle = values[i]!, dx = Math.cos(angle), dy = Math.sin(angle);
    rays.dx[i] = dx;
    rays.dy[i] = dy;
    if (!cast[i]) continue;
    const hit = next < BOUNDARY_RAYS && angle === boundaryAngle(next) ? boundary[next++]! : firstHit(query, angle, query.radius, dx, dy);
    rays.reach[i] = hit.t;
    rays.wall[i] = hit.wall;
  }
  return rays;
}

/** The hidden values between each two neighbouring cast values, the last run wrapping round to the first cast value. */
function settleRuns(query: RayQuery, rays: Rays): void {
  const { cast, length } = rays.plan;
  let first = 0;
  while (!cast[first]) first++;
  let left = first;
  do {
    let right = left + 1;
    while (right < length && !cast[right]) right++;
    if (right >= length) right = first;
    settle(query, rays, left, right);
    left = right;
  } while (left !== first);
}

/**
 * The hidden values between the cast values `left` and `right` (indices, wrapping at the end of
 * the plan): written from the wall of the run where it passes, else the middle one is cast and
 * the two halves are settled alike.
 */
function settle(query: RayQuery, rays: Rays, left: number, right: number): void {
  const { radius } = query;
  const { plan: { values, length }, dx, dy, reach, wall, along } = rays;
  const runs: number[] = [left, right];
  while (runs.length > 0) {
    const r = runs.pop()!, l = runs.pop()!;
    const inner = (r - l - 1 + length) % length;
    if (inner === 0) continue;
    const a = { t: reach[l]!, wall: wall[l]! }, b = { t: reach[r]!, wall: wall[r]! };
    if (oneWallGap(query, a, b) && awayFromSeam(values[l]!, values[r]!, r < l) && clearOfEdgeOn(query, values[l]!, values[r]!)) {
      for (let i = (l + 1) % length; i !== r; i = (i + 1) % length) along[i] = 1;
      continue;
    }
    const middle = (l + 1 + Math.floor((inner - 1) / 2)) % length;
    const hit = firstHit(query, values[middle]!, radius, dx[middle], dy[middle]);
    reach[middle] = hit.t;
    wall[middle] = hit.wall;
    runs.push(l, middle, middle, r);
  }
}

/** Rays nearer each other than this (radians) say all there is to say about what lies between them. */
const CLOSE = 2.5 * RAY_OFFSET;
/** Most halvings between two rays: a 64th of the turn comes down to `CLOSE` in twelve. */
const MAX_HALVINGS = 12;

/** The polygon: a corner for each value whose ray may turn the outline, and those between two rays where walls cross out of sight of any end. */
function corners(query: RayQuery, { plan, dx, dy, reach, wall, along }: Rays): Point[] {
  const { origin } = query;
  const polygon: Point[] = [];
  let last = -1;
  for (let i = 0; i < plan.length; i++) {
    if (along[i] === 1) continue;
    if (last >= 0) refined(query, plan.values[last]!, { t: reach[last]!, wall: wall[last]! }, plan.values[i]!, { t: reach[i]!, wall: wall[i]! }, MAX_HALVINGS, polygon);
    polygon.push({ x: origin.x + dx[i]! * reach[i]!, y: origin.y + dy[i]! * reach[i]! });
    last = i;
  }
  return polygon;
}

/**
 * Corners between two neighbouring rays that stop on different walls although no end lies
 * between them (two walls that cross, or a wall that leaves the radius): the gap is halved until
 * its rays are `CLOSE` or stop on one wall, so the outline follows the walls instead of cutting across.
 */
function refined(query: RayQuery, from: number, a: RayStop, to: number, b: RayStop, halvings: number, polygon: Point[]): void {
  if (a.wall === b.wall || halvings === 0 || to - from <= CLOSE) return;
  const { origin, radius } = query;
  const angle = (from + to) / 2, dx = Math.cos(angle), dy = Math.sin(angle);
  const hit = firstHit(query, angle, radius, dx, dy);
  refined(query, from, a, angle, hit, halvings - 1, polygon);
  polygon.push({ x: origin.x + dx * hit.t, y: origin.y + dy * hit.t });
  refined(query, angle, hit, to, b, halvings - 1, polygon);
}
