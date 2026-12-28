import type { Point } from '../types/visionTypes';
import { covers, SPAN_SLACK } from './angularSpans';
import type { RayQuery, RayStop } from './gridRays';
import { outlineThrough, rayBuffers } from './outlineCorners';
import { BOUNDARY_RAYS, RAY_OFFSET, boundaryAngle } from './rayPlan';
import { rayHitOn } from './visionGeometry';

const HIDDEN_SLACK = 1e-9;
const SWEEP_WIN = SPAN_SLACK + RAY_OFFSET;

const BOUNDARY_ANGLES = Float64Array.from({ length: BOUNDARY_RAYS }, (_, i) => boundaryAngle(i));
const BOUNDARY_COS = Float64Array.from({ length: BOUNDARY_RAYS }, (_, i) => Math.cos(boundaryAngle(i)));
const BOUNDARY_SIN = Float64Array.from({ length: BOUNDARY_RAYS }, (_, i) => Math.sin(boundaryAngle(i)));

/** Two numbers for each part of a list that waits to be sorted (`sortBy`). */
const sortStack = new Int32Array(128);
let actWalls = new Int32Array(512);
let rays = rayBuffers(4096);
const stop: RayStop = { t: 0, wall: -1 };

/** Input buffers of candidate walls and distinct endpoints prepared for `sweepCandidates`. */
export interface CandidateSweepInput {
  ordWalls: Int32Array;
  ordFrom: Float64Array;
  ordCount: number;
  seamWalls: Int32Array;
  seamCount: number;
  endAng: Float64Array;
  endDist: Float64Array;
  endCount: number;
}

/**
 * Single-pass angular sweep-line over BVH-pruned candidate walls: tests each distinct endpoint
 * against only the few active walls covering its bearing, emits ±`RAY_OFFSET` rays only for
 * visible endpoints, drops collinear interior vertices on the same wall, and refines multi-wall
 * or wall-circle gaps (including across the ±π seam).
 */
export function sweepCandidates(query: RayQuery, input: CandidateSweepInput): Point[] {
  const { origin, radius, grid } = query;
  const { coords, scratch } = grid;
  const { ordWalls, ordFrom, ordCount, seamWalls, seamCount, endAng, endDist, endCount } = input;
  const sFrom = scratch.from, sTo = scratch.to;

  sortBy(ordFrom, ordWalls, ordCount);
  sortBy(endAng, endDist, endCount);
  const total = BOUNDARY_RAYS + 3 * endCount;
  if (rays.angle.length < total) rays = rayBuffers(2 * total);
  const { angle, dx: rayDx, dy: rayDy, reach, wall } = rays;

  let nextW = 0, actN = 0, bi = 0, ei = 0, m = 0;
  let bestT = radius, bestW = -1;

  const advance = (ang: number): void => {
    const hi = ang + SWEEP_WIN;
    while (nextW < ordCount && ordFrom[nextW]! <= hi) {
      if (actN >= actWalls.length) { const n = new Int32Array(actWalls.length * 2); n.set(actWalls); actWalls = n; }
      actWalls[actN++] = ordWalls[nextW++]!;
    }
    const lo = ang - SWEEP_WIN;
    let keep = 0;
    for (let k = 0; k < actN; k++) {
      const w = actWalls[k]!;
      if (sTo[w]! >= lo) actWalls[keep++] = w;
    }
    actN = keep;
  };

  const evalActive = (ang: number, dx: number, dy: number): void => {
    bestT = radius;
    bestW = -1;
    for (let k = 0; k < actN; k++) {
      const w = actWalls[k]!;
      if (sFrom[w]! <= ang + SPAN_SLACK && sTo[w]! >= ang - SPAN_SLACK) {
        const t = rayHitOn(origin, dx, dy, coords, w);
        if (t < bestT) { bestT = t; bestW = w; }
      }
    }
    for (let k = 0; k < seamCount; k++) {
      const w = seamWalls[k]!;
      if (ang >= sFrom[w]! - SPAN_SLACK || ang <= sTo[w]! + SPAN_SLACK) {
        const t = rayHitOn(origin, dx, dy, coords, w);
        if (t < bestT) { bestT = t; bestW = w; }
      }
    }
  };

  const insertRay = (ang: number, t: number, w: number, dx: number, dy: number): void => {
    let pos = m;
    while (pos > 0 && angle[pos - 1]! > ang) pos--;
    if (pos > 0 && angle[pos - 1] === ang) return;
    if (pos < m) {
      for (let k = m; k > pos; k--) {
        angle[k] = angle[k - 1]!; reach[k] = reach[k - 1]!; wall[k] = wall[k - 1]!;
        rayDx[k] = rayDx[k - 1]!; rayDy[k] = rayDy[k - 1]!;
      }
    }
    angle[pos] = ang; reach[pos] = t; wall[pos] = w; rayDx[pos] = dx; rayDy[pos] = dy;
    m++;
  };

  while (bi < BOUNDARY_RAYS || ei < endCount) {
    const ba = bi < BOUNDARY_RAYS ? BOUNDARY_ANGLES[bi]! : Infinity;
    const ea = ei < endCount ? endAng[ei]! : Infinity;
    if (ba <= ea) {
      advance(ba);
      const dx = BOUNDARY_COS[bi]!, dy = BOUNDARY_SIN[bi]!;
      evalActive(ba, dx, dy);
      insertRay(ba, bestT, bestW, dx, dy);
      bi++;
    } else {
      let minDist = endDist[ei++]!;
      while (ei < endCount && endAng[ei] === ea) { if (endDist[ei]! < minDist) minDist = endDist[ei]!; ei++; }
      advance(ea);
      const dx = Math.cos(ea), dy = Math.sin(ea);
      evalActive(ea, dx, dy);
      const limit = Math.min(radius, minDist * (1 - HIDDEN_SLACK));
      if (bestT < limit) continue;
      const eaT = bestT, eaW = bestW;
      const a0 = ea - RAY_OFFSET, dx0 = Math.cos(a0), dy0 = Math.sin(a0);
      evalActive(a0, dx0, dy0);
      insertRay(a0, bestT, bestW, dx0, dy0);
      insertRay(ea, eaT, eaW, dx, dy);
      const a2 = ea + RAY_OFFSET, dx2 = Math.cos(a2), dy2 = Math.sin(a2);
      evalActive(a2, dx2, dy2);
      insertRay(a2, bestT, bestW, dx2, dy2);
    }
  }

  rays.count = m;
  return outlineThrough(query, rays, (at, dx, dy) => nearestCandidate(query, at, dx, dy));
}

/** Where the ray at `angle` stops, asked of every candidate. */
function nearestCandidate({ origin, radius, grid: { coords, scratch }, reachCount }: RayQuery, angle: number, dx: number, dy: number): RayStop {
  stop.t = radius;
  stop.wall = -1;
  for (let k = 0; k < reachCount; k++) {
    const i = scratch.reach[k]!;
    if (!covers(scratch.from[i]!, scratch.to[i]!, scratch.wraps[i] === 1, angle)) continue;
    const t = rayHitOn(origin, dx, dy, coords, i);
    if (t < stop.t) { stop.t = t; stop.wall = i; }
  }
  return stop;
}

/** Sorts the first `n` of `keys`, and `vals` along with them, in place. */
function sortBy(keys: Float64Array, vals: Int32Array | Float64Array, n: number): void {
  if (n <= 1) return;
  let sp = 0;
  sortStack[sp++] = 0; sortStack[sp++] = n - 1;
  while (sp > 0) {
    const hi = sortStack[--sp]!, lo = sortStack[--sp]!;
    if (hi - lo <= 16) {
      for (let i = lo + 1; i <= hi; i++) {
        const kv = keys[i]!, vv = vals[i]!;
        let j = i - 1;
        while (j >= lo && keys[j]! > kv) { keys[j + 1] = keys[j]!; vals[j + 1] = vals[j]!; j--; }
        keys[j + 1] = kv; vals[j + 1] = vv;
      }
      continue;
    }
    const pivot = keys[(lo + hi) >> 1]!;
    let i = lo, j = hi;
    while (i <= j) {
      while (keys[i]! < pivot) i++;
      while (keys[j]! > pivot) j--;
      if (i <= j) {
        const tk = keys[i]!; keys[i] = keys[j]!; keys[j] = tk;
        const tv = vals[i]!; vals[i] = vals[j]!; vals[j] = tv;
        i++; j--;
      }
    }
    // The smaller part is sorted next, so the parts waiting are never more than the times the list can be halved.
    const leftFirst = j - lo < hi - i;
    if (leftFirst && i < hi) { sortStack[sp++] = i; sortStack[sp++] = hi; }
    if (lo < j) { sortStack[sp++] = lo; sortStack[sp++] = j; }
    if (!leftFirst && i < hi) { sortStack[sp++] = i; sortStack[sp++] = hi; }
  }
}
