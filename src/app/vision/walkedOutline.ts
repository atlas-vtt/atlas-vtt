import type { Point } from '../types/visionTypes';
import { castRayStop, endAngleOf, type RayQuery } from './gridRays';
import { endHints, isEndHidden, type EndHints } from './hiddenEnds';
import { outlineThrough, rayBuffers } from './outlineCorners';
import { BOUNDARY_RAYS, RAY_OFFSET, boundaryAngle } from './rayPlan';

const BOUNDARY_ANGLES = Float64Array.from({ length: BOUNDARY_RAYS }, (_, i) => boundaryAngle(i));
const BOUNDARY_COS = BOUNDARY_ANGLES.map(Math.cos);
const BOUNDARY_SIN = BOUNDARY_ANGLES.map(Math.sin);

/** Memory every sweep uses again. */
const boundaryReach = new Float64Array(BOUNDARY_RAYS);
const boundaryWall = new Int32Array(BOUNDARY_RAYS);
let castAngles = new Float64Array(2048);
let rays = rayBuffers(8192);

/**
 * The outline of `query` (no limited walls), each ray walked through the wall grid: for places
 * where so many walls lie over each other that testing all of them at every angle costs more.
 */
export function walkedOutline(query: RayQuery): Point[] {
  for (let i = 0; i < BOUNDARY_RAYS; i++) {
    const stop = castRayStop(query, BOUNDARY_ANGLES[i]!, query.radius, BOUNDARY_COS[i]!, BOUNDARY_SIN[i]!);
    boundaryReach[i] = stop.t;
    boundaryWall[i] = stop.wall;
  }
  planRays(visibleEnds(query, endHints(boundaryWall)));
  castRays(query);
  return outlineThrough(query, rays, (angle, dx, dy) => castRayStop(query, angle, query.radius, dx, dy));
}

/** Leaves in `castAngles` the bearing of every distinct wall end in reach that no nearer wall hides, and returns how many. */
function visibleEnds(query: RayQuery, hints: EndHints): number {
  const { grid, origin, reachCount } = query;
  const { scratch, coords, ends } = grid;
  if (castAngles.length < 2 * reachCount) castAngles = new Float64Array(Math.max(2048, 2 * reachCount));
  let castCount = 0;
  for (let k = 0; k < reachCount; k++) {
    const wall = scratch.reach[k]!;
    for (let slot = wall * 2; slot <= wall * 2 + 1; slot++) {
      const end = ends[slot]!;
      if (scratch.endHidden[end] !== 0) continue;
      const x = coords[slot * 2]!, y = coords[slot * 2 + 1]!;
      if (x === origin.x && y === origin.y) {
        scratch.endHidden[end] = 1;
        continue;
      }
      const angle = endAngleOf(query, slot);
      if (isEndHidden(query, x, y, angle, hints)) {
        scratch.endHidden[end] = 1;
      } else {
        scratch.endHidden[end] = 2;
        castAngles[castCount++] = angle;
      }
    }
  }
  return castCount;
}

/** Puts the angles to cast into `rays`, in order and each once: the boundary rays, and three at each of the first `count` of `castAngles`. */
function planRays(count: number): void {
  const ends = castAngles.subarray(0, count).sort();
  const total = BOUNDARY_RAYS + 3 * count;
  if (rays.angle.length < total) rays = rayBuffers(2 * total);
  let boundary = 0, low = 0, mid = 0, high = 0, last = -Infinity;
  rays.count = 0;
  for (let k = 0; k < total; k++) {
    const a = boundary < BOUNDARY_RAYS ? BOUNDARY_ANGLES[boundary]! : Infinity;
    const b = low < count ? ends[low]! - RAY_OFFSET : Infinity;
    const c = mid < count ? ends[mid]! : Infinity;
    const d = high < count ? ends[high]! + RAY_OFFSET : Infinity;
    const angle = Math.min(a, b, c, d);
    if (angle === a) boundary++;
    else if (angle === b) low++;
    else if (angle === c) mid++;
    else high++;
    if (angle !== last) rays.angle[rays.count++] = angle;
    last = angle;
  }
}

/** Casts every planned ray but the boundary rays, which are cast already. */
function castRays(query: RayQuery): void {
  let next = 0;
  for (let i = 0; i < rays.count; i++) {
    const angle = rays.angle[i]!;
    const boundary = next < BOUNDARY_RAYS && angle === BOUNDARY_ANGLES[next] ? next++ : -1;
    const dx = boundary < 0 ? Math.cos(angle) : BOUNDARY_COS[boundary]!, dy = boundary < 0 ? Math.sin(angle) : BOUNDARY_SIN[boundary]!;
    rays.dx[i] = dx;
    rays.dy[i] = dy;
    const stop = boundary < 0 ? castRayStop(query, angle, query.radius, dx, dy) : null;
    rays.reach[i] = stop ? stop.t : boundaryReach[boundary]!;
    rays.wall[i] = stop ? stop.wall : boundaryWall[boundary]!;
  }
}
