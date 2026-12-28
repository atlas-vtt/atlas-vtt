import type { WallSegment } from '../types/wallTypes';
import { WALL_LIMITED } from './wallReach';

/** Minimum wall count where building a BVH pays off over scanning grid cells directly. */
export const BVH_MIN_WALLS = 64;
const LEAF_SIZE = 8;
/** Conservative mask for mutable wall arrays whose per-wall channel/limited flags may change in place. */
const ALL_CHANNELS = 15;

/** Flat AABB bounding-volume hierarchy over a `WallGrid`'s walls for front-to-back occlusion pruning. */
export interface WallBVH {
  minX: Float64Array;
  minY: Float64Array;
  maxX: Float64Array;
  maxY: Float64Array;
  /** `>= 0`: left child node index; `< 0`: bitwise complement of start index in `order`. */
  left: Int32Array;
  /** For internal nodes: right child index; for leaves: number of walls starting at `~left`. */
  right: Int32Array;
  /** Bitmask of channels/limited flags present in this subtree (`WALL_SIGHT | WALL_LIGHT | WALL_ANY | WALL_LIMITED`). */
  mask: Uint8Array;
  /** Wall indices permuted so each leaf occupies a contiguous slice. */
  order: Int32Array;
  nodeCount: number;
}

/** Builds a compact median-split AABB BVH from packed wall coordinates and optional precomputed `kinds`. */
export function buildWallBVH(walls: readonly WallSegment[], coords: Float64Array, kinds: Uint8Array | null): WallBVH {
  const n = walls.length;
  const wMinX = new Float64Array(n), wMinY = new Float64Array(n);
  const wMaxX = new Float64Array(n), wMaxY = new Float64Array(n);
  const wMidX = new Float64Array(n), wMidY = new Float64Array(n);
  const order = new Int32Array(n);
  let active = 0;
  for (let i = 0; i < n; i++) {
    if (kinds && kinds[i] === 0) continue;
    const at = i * 4;
    const x1 = coords[at]!, y1 = coords[at + 1]!, x2 = coords[at + 2]!, y2 = coords[at + 3]!;
    wMinX[i] = x1 < x2 ? x1 : x2;
    wMaxX[i] = x1 > x2 ? x1 : x2;
    wMinY[i] = y1 < y2 ? y1 : y2;
    wMaxY[i] = y1 > y2 ? y1 : y2;
    wMidX[i] = 0.5 * (x1 + x2);
    wMidY[i] = 0.5 * (y1 + y2);
    order[active++] = i;
  }
  const maxNodes = Math.max(1, 2 * active);
  const minX = new Float64Array(maxNodes), minY = new Float64Array(maxNodes);
  const maxX = new Float64Array(maxNodes), maxY = new Float64Array(maxNodes);
  const left = new Int32Array(maxNodes), right = new Int32Array(maxNodes);
  const mask = new Uint8Array(maxNodes);
  let nodeCount = 0;

  const build = (start: number, count: number): number => {
    const id = nodeCount++;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    let cx0 = Infinity, cy0 = Infinity, cx1 = -Infinity, cy1 = -Infinity;
    let m = kinds ? 0 : ALL_CHANNELS;
    for (let k = start, end = start + count; k < end; k++) {
      const i = order[k]!;
      if (kinds) m |= kinds[i]!;
      if (wMinX[i]! < x0) x0 = wMinX[i]!;
      if (wMinY[i]! < y0) y0 = wMinY[i]!;
      if (wMaxX[i]! > x1) x1 = wMaxX[i]!;
      if (wMaxY[i]! > y1) y1 = wMaxY[i]!;
      if (wMidX[i]! < cx0) cx0 = wMidX[i]!;
      if (wMidY[i]! < cy0) cy0 = wMidY[i]!;
      if (wMidX[i]! > cx1) cx1 = wMidX[i]!;
      if (wMidY[i]! > cy1) cy1 = wMidY[i]!;
    }
    minX[id] = x0;
    minY[id] = y0;
    maxX[id] = x1;
    maxY[id] = y1;
    mask[id] = m & (ALL_CHANNELS | WALL_LIMITED);
    if (count <= LEAF_SIZE) {
      left[id] = ~start;
      right[id] = count;
      return id;
    }
    const splitX = cx1 - cx0 >= cy1 - cy0;
    const pivot = splitX ? 0.5 * (cx0 + cx1) : 0.5 * (cy0 + cy1);
    const mids = splitX ? wMidX : wMidY;
    let lo = start, hi = start + count - 1;
    while (lo <= hi) {
      if (mids[order[lo]!]! < pivot) lo++;
      else {
        const tmp = order[lo]!;
        order[lo] = order[hi]!;
        order[hi] = tmp;
        hi--;
      }
    }
    let split = lo - start;
    if (split === 0 || split === count) split = count >> 1;
    left[id] = build(start, split);
    right[id] = build(start + split, count - split);
    return id;
  };

  if (active > 0) build(0, active);
  return {
    minX: minX.subarray(0, nodeCount),
    minY: minY.subarray(0, nodeCount),
    maxX: maxX.subarray(0, nodeCount),
    maxY: maxY.subarray(0, nodeCount),
    left: left.subarray(0, nodeCount),
    right: right.subarray(0, nodeCount),
    mask: mask.subarray(0, nodeCount),
    order: order.subarray(0, active),
    nodeCount,
  };
}
