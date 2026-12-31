import type { Point } from '../types/visionTypes';
import { pointInPolygon } from './visibility';

/** Edges to a run, and runs to a stretch: a question reads the boxes of the stretches, then of the runs in the few that matter, then their edges. */
const RUN = 8;
const STRETCH = RUN * 8;
/** An outline of fewer corners is read whole. */
const LEAST = 24;
/** Outlines are indexed when asked about for this time: one asked once costs no more than reading it. */
const ASKED_BEFORE_INDEX = 2;
/** How far, by its size, a crossing worked out in floating point may lie beside its edge. */
const ROUNDING = 1e-9;

/** An outline laid out for questions: edge k runs from corner k to the next, and boxes lie around every run and stretch of edges. */
interface OutlineIndex {
  readonly corners: number;
  /** x and y of each corner, the first again at the end. */
  readonly xy: Float64Array;
  /** minX, minY, maxX, maxY of each. */
  readonly runs: Float64Array;
  readonly stretches: Float64Array;
  /** Beyond a box by this much, no crossing of its edges is there. */
  readonly margin: number;
}

/** Per outline: how often it was asked about before it had an index, or its index; null for one with a corner nowhere. Outlines are never changed in place. */
const indexes = new WeakMap<readonly Point[], OutlineIndex | number | null>();

/** The index of `outline`, from its second question on. */
function askedIndex(outline: readonly Point[]): OutlineIndex | null {
  if (outline.length < LEAST) return null;
  const known = indexes.get(outline);
  if (known !== undefined && typeof known !== 'number') return known;
  const asked = (known ?? 0) + 1;
  const index = asked < ASKED_BEFORE_INDEX ? asked : indexOf(outline);
  indexes.set(outline, index);
  return typeof index === 'number' ? null : index;
}

function boxesOf(xy: Float64Array, corners: number, edges: number): Float64Array {
  const boxes = new Float64Array(4 * Math.ceil(corners / edges));
  for (let box = 0; box * 4 < boxes.length; box++) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let i = box * edges, last = Math.min(corners, (box + 1) * edges); i <= last; i++) {
      const x = xy[i * 2]!;
      const y = xy[i * 2 + 1]!;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    boxes[box * 4] = minX;
    boxes[box * 4 + 1] = minY;
    boxes[box * 4 + 2] = maxX;
    boxes[box * 4 + 3] = maxY;
  }
  return boxes;
}

function indexOf(outline: readonly Point[]): OutlineIndex | null {
  const corners = outline.length;
  const xy = new Float64Array(2 * (corners + 1));
  let most = 1;
  for (let i = 0; i <= corners; i++) {
    const { x, y } = outline[i === corners ? 0 : i]!;
    xy[i * 2] = x;
    xy[i * 2 + 1] = y;
    most = Math.max(most, Math.abs(x), Math.abs(y));
  }
  if (!Number.isFinite(most)) return null;
  return { corners, xy, runs: boxesOf(xy, corners, RUN), stretches: boxesOf(xy, corners, STRETCH), margin: most * ROUNDING };
}

/** Whether the edges in a box from edge `from` to `to` cross the ray that leaves (`x`, `y`) to the right an odd number of times: 0 no, 1 yes, -1 where the box leaves it open. */
function crossed({ xy, margin }: OutlineIndex, boxes: Float64Array, box: number, from: number, to: number, x: number, y: number): 0 | 1 | -1 {
  // An edge counts where one end lies above and one not.
  if (y < boxes[box + 1]! || y >= boxes[box + 3]! || boxes[box + 2]! + margin < x) return 0;
  // Edges in a row that all lie to the right cross as often, odd or even, as the way from their first corner to their last.
  if (boxes[box]! - margin > x) return (xy[from * 2 + 1]! > y) !== (xy[to * 2 + 1]! > y) ? 1 : 0;
  return -1;
}

/**
 * `pointInPolygon`, to the last bit, for an outline asked about many times: from its second question on, only the edges
 * near the point are read.
 */
export function insidePolygon(point: Point, polygon: readonly Point[]): boolean {
  const index = askedIndex(polygon);
  if (!index) return pointInPolygon(point, polygon);
  const { x, y } = point;
  if (Number.isNaN(x) || Number.isNaN(y)) return false;
  const { corners, xy, runs, stretches } = index;
  let inside = 0;
  for (let start = 0, box = 0; start < corners; start += STRETCH, box += 4) {
    const end = Math.min(corners, start + STRETCH);
    const whole = crossed(index, stretches, box, start, end, x, y);
    if (whole >= 0) {
      inside ^= whole;
      continue;
    }
    for (let from = start; from < end; from += RUN) {
      const to = Math.min(end, from + RUN);
      const run = crossed(index, runs, (from / RUN) * 4, from, to, x, y);
      if (run >= 0) {
        inside ^= run;
        continue;
      }
      for (let i = from; i < to; i++) {
        const by = xy[i * 2 + 1]!;
        const ay = xy[i * 2 + 3]!;
        if ((ay > y) === (by > y)) continue;
        const ax = xy[i * 2 + 2]!;
        if (x < ((xy[i * 2]! - ax) * (y - ay)) / (by - ay) + ax) inside ^= 1;
      }
    }
  }
  return inside === 1;
}

/** An edge from (`ax`, `ay`) to (`bx`, `by`), whose second corner is the outline's `i`th. */
export type EdgeVisit = (ax: number, ay: number, bx: number, by: number, i: number) => void;

/** Calls `visit` with every edge of `outline` whose box comes within `limit` of `at` along both axes, and with no other. */
export function edgesWithin(outline: readonly Point[], at: Point, limit: number, visit: EdgeVisit): void {
  const [left, top, right, bottom] = [at.x - limit, at.y - limit, at.x + limit, at.y + limit];
  const near = (ax: number, ay: number, bx: number, by: number, i: number): void => {
    if ((ax < bx ? ax : bx) < right && (ax > bx ? ax : bx) > left && (ay < by ? ay : by) < bottom && (ay > by ? ay : by) > top) visit(ax, ay, bx, by, i);
  };
  const index = askedIndex(outline);
  if (!index) {
    for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) near(outline[j]!.x, outline[j]!.y, outline[i]!.x, outline[i]!.y, i);
    return;
  }
  const { corners, xy, runs, stretches } = index;
  const apart = (boxes: Float64Array, box: number): boolean => boxes[box]! >= right || boxes[box + 1]! >= bottom || boxes[box + 2]! <= left || boxes[box + 3]! <= top;
  for (let start = 0; start < corners; start += STRETCH) {
    if (apart(stretches, (start / STRETCH) * 4)) continue;
    for (let from = start, end = Math.min(corners, start + STRETCH); from < end; from += RUN) {
      if (apart(runs, (from / RUN) * 4)) continue;
      for (let i = from; i < Math.min(end, from + RUN); i++) near(xy[i * 2]!, xy[i * 2 + 1]!, xy[i * 2 + 2]!, xy[i * 2 + 3]!, i + 1 === corners ? 0 : i + 1);
    }
  }
}
