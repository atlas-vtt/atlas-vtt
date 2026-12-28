import type { Point } from '../types/visionTypes';
import type { WallChannel } from '../types/wallTypes';
import { sweepCandidates } from './angularSweep';
import { walkedOutline } from './walkedOutline';
import type { RayQuery } from './gridRays';
import { boxMinDist, OcclusionTracker } from './occlusionIntervals';
import { buildWallBVH, BVH_MIN_WALLS } from './wallBvh';
import { forCellRows, type WallGrid } from './wallGrid';
import { blocksFrom, kindBlocksFrom, WALL_ANY, WALL_LIGHT, WALL_LIMITED, WALL_SIGHT } from './wallReach';

const TWO_PI = 2 * Math.PI;
/** Minimum squared distance from origin before a wall may occlude others (10,000x above rayHit's EPSILON=1e-10). */
const MIN_OCCLUDE_DIST_SQ = 1e-12;
/** Above this average active wall count per angle (hostile piles), fall back to grid-walk raycasting. */
const MAX_SWEEP_ACTIVE = 32;
const MAX_SWEEP_SEAM = 64;
/** Grid-cell box count below which scanning cells directly beats BVH heap traversal (short reflection ranges). */
const GRID_SCAN_MAX_CELLS = 400;

const tracker = new OcclusionTracker();
let seamWalls = new Int32Array(512);
let ordWalls = new Int32Array(2048);
let ordFrom = new Float64Array(2048);
let endAng = new Float64Array(2048);
let endDist = new Float64Array(2048);

/**
 * Output-sensitive visibility sweep: uses front-to-back BVH deferred-occlusion pruning for wide
 * queries (skipping ~95% of walls on large caves) and direct cell scan for tiny radii, then runs
 * a single-pass angular sweep-line when active depth is modest or falls back to `WallGrid` walks
 * on hostile piles. Returns null when a limited wall is in reach.
 */
export function bvhVisibilitySweep(grid: WallGrid, origin: Point, radius: number, channel?: WallChannel): Point[] | null {
  const { walls, coords, ends, kinds, scratch, cols, cell } = grid;
  const ox = origin.x, oy = origin.y;
  const radiusSq = radius * radius;
  const chBit = channel === 'sight' ? WALL_SIGHT : channel === 'light' ? WALL_LIGHT : WALL_ANY;

  scratch.call = scratch.call >= 0xfffffffe ? 1 : scratch.call + 1;
  if (scratch.call === 1) { scratch.inReach.fill(0); scratch.endCall.fill(0); }
  const call = scratch.call;
  const query: RayQuery = { grid, origin, radius, call, reachCount: 0, limited: false, edgeOn: [] };

  let totalSpan = 0, seamCount = 0, ordCount = 0, endCount = 0;

  const endBearing = (slot: number): number => {
    const e = ends[slot]!;
    if (scratch.endCall[e] !== call) {
      scratch.endCall[e] = call;
      const dx = coords[slot * 2]! - ox, dy = coords[slot * 2 + 1]! - oy;
      const ang = Math.atan2(dy, dx);
      scratch.endAngle[e] = ang;
      scratch.endHidden[e] = 0;
      if (dx !== 0 || dy !== 0) {
        if (endCount >= endAng.length) {
          const cap = endAng.length * 2;
          const na = new Float64Array(cap); na.set(endAng); endAng = na;
          const nd = new Float64Array(cap); nd.set(endDist); endDist = nd;
        }
        endAng[endCount] = ang;
        endDist[endCount++] = Math.sqrt(dx * dx + dy * dy);
      }
    }
    return scratch.endAngle[e]!;
  };

  const addCandidate = (i: number, from: number, to: number, wraps: boolean): void => {
    scratch.inReach[i] = call;
    scratch.reach[query.reachCount++] = i;
    scratch.from[i] = from;
    scratch.to[i] = to;
    scratch.wraps[i] = wraps ? 1 : 0;
    if (wraps) {
      totalSpan += TWO_PI - from + to;
      if (seamCount >= seamWalls.length) { const n = new Int32Array(seamWalls.length * 2); n.set(seamWalls); seamWalls = n; }
      seamWalls[seamCount++] = i;
    } else {
      totalSpan += to - from;
      if (ordCount >= ordWalls.length) {
        const cap = ordWalls.length * 2;
        const nw = new Int32Array(cap); nw.set(ordWalls); ordWalls = nw;
        const nf = new Float64Array(cap); nf.set(ordFrom); ordFrom = nf;
      }
      ordFrom[ordCount] = from;
      ordWalls[ordCount++] = i;
    }
  };

  const gridSide = Math.ceil((2 * radius) / cell + 2);
  const useBVH = walls.length >= BVH_MIN_WALLS && gridSide * gridSide > GRID_SCAN_MAX_CELLS;

  if (!useBVH) {
    const considerCellWall = (i: number): void => {
      if (scratch.inReach[i] === call || query.limited) return;
      if (kinds ? !kindBlocksFrom(kinds, coords, i, origin, channel) : !blocksFrom(walls[i]!, origin, channel)) return;
      const at = i * 4;
      const x1 = coords[at]!, y1 = coords[at + 1]!, x2 = coords[at + 2]!, y2 = coords[at + 3]!;
      const ex = x2 - x1, ey = y2 - y1, lenSq = ex * ex + ey * ey;
      const u = lenSq === 0 ? 0 : Math.max(0, Math.min(1, ((ox - x1) * ex + (oy - y1) * ey) / lenSq));
      const px = x1 + u * ex - ox, py = y1 + u * ey - oy;
      if (px * px + py * py > radiusSq) return;
      if (kinds ? (kinds[i]! & WALL_LIMITED) !== 0 : !!walls[i]!.limited) { query.limited = true; return; }
      const a1 = endBearing(i * 2), a2 = endBearing(i * 2 + 1);
      const lo = a1 < a2 ? a1 : a2, hi = a1 < a2 ? a2 : a1;
      const wraps = hi - lo > Math.PI;
      const cross = (x1 - ox) * ey - (y1 - oy) * ex;
      const farSq = Math.max((x1 - ox) ** 2 + (y1 - oy) ** 2, (x2 - ox) ** 2 + (y2 - oy) ** 2);
      if (cross !== 0 && cross * cross < 1e-10 * farSq * lenSq) query.edgeOn.push(i);
      addCandidate(i, wraps ? hi : lo, wraps ? lo : hi, wraps);
    };
    const { minX, minY, rows } = grid;
    if (ox - radius <= minX && oy - radius <= minY && ox + radius >= minX + cols * cell && oy + radius >= minY + rows * cell) {
      for (let i = 0; i < walls.length && !query.limited; i++) considerCellWall(i);
    } else {
      forCellRows(grid, ox, oy, ox, oy, radius, (row, first, last) => {
        for (let c = row * cols + first; c <= row * cols + last && !query.limited; c++) {
          for (let k = grid.starts[c]!, end = grid.starts[c + 1]!; k < end && !query.limited; k++) considerCellWall(grid.items[k]!);
        }
      });
    }
  } else {
    const bvh = (grid.bvh ??= buildWallBVH(walls, coords, kinds));
    const { minX, minY, maxX, maxY, left, right, mask, order } = bvh;
    tracker.reset();
    if (bvh.nodeCount > 0 && (mask[0]! & chBit) !== 0) {
      const d0 = boxMinDist(ox, oy, minX[0]!, minY[0]!, maxX[0]!, maxY[0]!);
      if (d0 <= radius) tracker.pushNode(d0, 0);
    }
    while (tracker.heapN > 0 && !query.limited) {
      if (tracker.heapDist[0]! > radius || tracker.isFull()) break;
      const item = tracker.pop();
      if (item < 0) { tracker.applyEvent(~item); continue; }
      if (tracker.computeBoxSpan(ox, oy, minX[item]!, minY[item]!, maxX[item]!, maxY[item]!)
        && tracker.coversSpan(tracker.boxFrom, tracker.boxTo, tracker.boxWraps)) continue;
      const l = left[item]!;
      if (l >= 0) {
        const r = right[item]!;
        if ((mask[l]! & chBit) !== 0) { const dl = boxMinDist(ox, oy, minX[l]!, minY[l]!, maxX[l]!, maxY[l]!); if (dl <= radius) tracker.pushNode(dl, l); }
        if ((mask[r]! & chBit) !== 0) { const dr = boxMinDist(ox, oy, minX[r]!, minY[r]!, maxX[r]!, maxY[r]!); if (dr <= radius) tracker.pushNode(dr, r); }
      } else {
        const start = ~l, end = start + right[item]!;
        for (let k = start; k < end; k++) {
          const i = order[k]!;
          if (kinds ? !kindBlocksFrom(kinds, coords, i, origin, channel) : !blocksFrom(walls[i]!, origin, channel)) continue;
          const at = i * 4;
          const x1 = coords[at]!, y1 = coords[at + 1]!, x2 = coords[at + 2]!, y2 = coords[at + 3]!;
          const ex = x2 - x1, ey = y2 - y1, lenSq = ex * ex + ey * ey;
          const u = lenSq === 0 ? 0 : Math.max(0, Math.min(1, ((ox - x1) * ex + (oy - y1) * ey) / lenSq));
          const cx = x1 + u * ex, cy = y1 + u * ey;
          const dMinSq = (cx - ox) ** 2 + (cy - oy) ** 2;
          if (dMinSq > radiusSq) continue;
          if (kinds ? (kinds[i]! & WALL_LIMITED) !== 0 : !!walls[i]!.limited) { query.limited = true; break; }
          const a1 = endBearing(i * 2), a2 = endBearing(i * 2 + 1);
          const lo = a1 < a2 ? a1 : a2, hi = a1 < a2 ? a2 : a1;
          const wraps = hi - lo > Math.PI;
          const from = wraps ? hi : lo, to = wraps ? lo : hi;
          if (tracker.coversSpan(from, to, wraps)) continue;
          addCandidate(i, from, to, wraps);
          const cross = (x1 - ox) * ey - (y1 - oy) * ex;
          const d1Sq = (x1 - ox) ** 2 + (y1 - oy) ** 2, d2Sq = (x2 - ox) ** 2 + (y2 - oy) ** 2;
          const farSq = d1Sq > d2Sq ? d1Sq : d2Sq;
          if (cross !== 0 && cross * cross < 1e-10 * farSq * lenSq) {
            query.edgeOn.push(i);
          } else if (cross !== 0 && dMinSq > MIN_OCCLUDE_DIST_SQ) {
            pushWallOcclusion(ox, oy, x1, y1, a1, d1Sq, x2, y2, a2, d2Sq, u, cx, cy, dMinSq, from, to, wraps);
          }
        }
      }
    }
  }
  if (query.limited || query.edgeOn.some((i) => almostThrough(coords, i, ox, oy))) return null;
  if (totalSpan / TWO_PI > MAX_SWEEP_ACTIVE || seamCount > MAX_SWEEP_SEAM) return walkedOutline(query);
  return sweepCandidates(query, { ordWalls, ordFrom, ordCount, seamWalls, seamCount, endAng, endDist, endCount });
}

/**
 * Whether the line of wall `i` passes the origin within a ten-thousandth of a pixel. Where a ray
 * meets such a wall is lost in rounding, and only the full sweep's many rays tell of it.
 */
function almostThrough(coords: Float64Array, i: number, ox: number, oy: number): boolean {
  const x = coords[i * 4]!, y = coords[i * 4 + 1]!, ex = coords[i * 4 + 2]! - x, ey = coords[i * 4 + 3]! - y;
  const cross = (x - ox) * ey - (y - oy) * ex;
  return cross * cross < 1e-8 * (ex * ex + ey * ey);
}

/** Pushes occlusion event(s) for a solid non-edge-on wall, splitting a long wall near the origin at its closest point for early pruning. */
function pushWallOcclusion(
  ox: number, oy: number,
  x1: number, y1: number, a1: number, d1Sq: number,
  x2: number, y2: number, a2: number, d2Sq: number,
  u: number, cx: number, cy: number, dMinSq: number,
  from: number, to: number, wraps: boolean,
): void {
  const farSq = d1Sq > d2Sq ? d1Sq : d2Sq;
  if (farSq <= 4 * dMinSq || u <= 0.05 || u >= 0.95) {
    tracker.pushOcclusion(Math.sqrt(farSq) * (1 + 1e-6), from, to, wraps);
    return;
  }
  const ac = Math.atan2(cy - oy, cx - ox);
  pushSubSegment(ox, oy, x1, y1, a1, d1Sq, cx, cy, ac, dMinSq, 1);
  pushSubSegment(ox, oy, cx, cy, ac, dMinSq, x2, y2, a2, d2Sq, 1);
}

function pushSubSegment(ox: number, oy: number, x1: number, y1: number, a1: number, d1Sq: number, x2: number, y2: number, a2: number, d2Sq: number, depth: number): void {
  const nearSq = d1Sq < d2Sq ? d1Sq : d2Sq, farSq = d1Sq > d2Sq ? d1Sq : d2Sq;
  if (depth > 0 && farSq > 4 * nearSq) {
    const mx = 0.5 * (x1 + x2), my = 0.5 * (y1 + y2);
    const am = Math.atan2(my - oy, mx - ox), dmSq = (mx - ox) ** 2 + (my - oy) ** 2;
    pushSubSegment(ox, oy, x1, y1, a1, d1Sq, mx, my, am, dmSq, depth - 1);
    pushSubSegment(ox, oy, mx, my, am, dmSq, x2, y2, a2, d2Sq, depth - 1);
    return;
  }
  const lo = a1 < a2 ? a1 : a2, hi = a1 < a2 ? a2 : a1, wraps = hi - lo > Math.PI;
  tracker.pushOcclusion(Math.sqrt(farSq) * (1 + 1e-6), wraps ? hi : lo, wraps ? lo : hi, wraps);
}
