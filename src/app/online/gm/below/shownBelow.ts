import { REFLECTION } from '../../../lighting/lightingConstants';
import { showsBelow, VIEWED, VOID, type LevelStack } from '../../../levels/levelStack';
import { paintPolygon, polygonBox, type TexelBox } from '../../../levels/surfaceRaster';
import type { Point } from '../../../types/visionTypes';
import type { WallSegment } from '../../../types/wallTypes';
import type { LightReach } from '../../../vision/sight';

/** A part of the world in world pixels. */
export interface WorldBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Something that throws light or looks: where from, and how far. An area light glows from its corners too. */
export interface Source {
  readonly from: readonly Point[];
  readonly range: number;
}

/**
 * `stack` with only the floors it shows somewhere, as players are told it: a floor the view passes by leaves no gap in
 * the count. Null where it shows none.
 */
export function shownStack(stack: LevelStack | null): LevelStack | null {
  if (stack === null) return null;
  const shown = stack.levels.flatMap((_, index) => (index > VIEWED && showsBelow(stack, index) ? [index] : []));
  if (shown.length === 0) return null;
  if (shown.length === stack.levels.length - 1) return stack;
  const place = new Map(shown.map((index, at) => [index, at + 1]));
  return { ...stack, levels: [stack.levels[VIEWED]!, ...shown.map((index) => stack.levels[index]!)], cells: stack.cells.map((value) => (value === VIEWED || value === VOID ? value : place.get(value)!)) };
}

/** The texels where a stack shows one of its floors, and what of that floor's world players can tell from there. */
export class ShownBelow {
  /** The bounds of those texels in the world. */
  readonly box: WorldBox;
  private readonly known = new WeakMap<readonly Point[], boolean>();

  constructor(readonly stack: LevelStack, readonly index: number) {
    const { grid, box, cells } = stack;
    let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
    if (box !== null) {
      for (let i = cells.indexOf(index); i >= 0; i = cells.indexOf(index, i + 1)) {
        const row = Math.floor(i / box.columns);
        const column = i - row * box.columns;
        [left, right] = [Math.min(left, column), Math.max(right, column)];
        [top, bottom] = [Math.min(top, row), Math.max(bottom, row)];
      }
    }
    this.box = left > right || box === null
      ? { x: 0, y: 0, width: 0, height: 0 }
      : { x: (box.x + left) * grid.texel, y: (box.y + top) * grid.texel, width: (right - left + 1) * grid.texel, height: (bottom - top + 1) * grid.texel };
  }

  /** Whether `polygon` touches a texel that shows the floor; kept by the polygon, which its maker hands out anew once it changes. */
  touches(polygon: readonly Point[]): boolean {
    let touches = this.known.get(polygon);
    if (touches === undefined) this.known.set(polygon, touches = this.touchesNow(polygon));
    return touches;
  }

  /** Whether any of a light reaches a place that shows the floor: straight, from its area, or given back by the floor it lights. */
  lights(reach: LightReach): boolean {
    return this.touches(reach.polygon) || (reach.parts ?? []).some((part) => this.touches(part.polygon)) || (reach.reflection ?? []).some((part) => this.touches(part.polygon));
  }

  private touchesNow(polygon: readonly Point[]): boolean {
    const { grid, box, cells } = this.stack;
    if (box === null || polygon.length < 3) return false;
    const bounds = polygonBox(polygon, grid.texel, grid.columns, grid.rows);
    const area = bounds && meet(bounds, box);
    if (area === null) return false;
    // Painted as floor is, wherever the polygon touches a texel at all.
    const free = new Uint8Array(area.columns * area.rows).fill(1);
    paintPolygon(polygon, grid.texel, area, false, free, area);
    for (let i = free.indexOf(0); i >= 0; i = free.indexOf(0, i + 1)) {
      const row = Math.floor(i / area.columns);
      if (cells[(area.y + row - box.y) * box.columns + area.x - box.x + i - row * area.columns] === this.index) return true;
    }
    return false;
  }
}

function meet(a: TexelBox, b: TexelBox): TexelBox | null {
  const [x, y] = [Math.max(a.x, b.x), Math.max(a.y, b.y)];
  const [right, bottom] = [Math.min(a.x + a.columns, b.x + b.columns), Math.min(a.y + a.rows, b.y + b.rows)];
  return right > x && bottom > y ? { x, y, columns: right - x, rows: bottom - y } : null;
}

/** `box` grown by as far as the light a lit floor gives back reaches: a wall there may stand in its way. */
export function litSurroundings(box: WorldBox, cellSize: number): WorldBox {
  const by = REFLECTION.cells * cellSize;
  return { x: box.x - by, y: box.y - by, width: box.width + 2 * by, height: box.height + 2 * by };
}

const cornersOf = ({ x, y, width, height }: WorldBox): Point[] => [{ x, y }, { x: x + width, y }, { x: x + width, y: y + height }, { x, y: y + height }];
const cross = (o: Point, a: Point, b: Point): number => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

/** The convex hull of `points`, counter-clockwise (Andrew's monotone chain). */
function hull(points: readonly Point[]): Point[] {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  const half = (from: readonly Point[]): Point[] => {
    const chain: Point[] = [];
    for (const point of from) {
      while (chain.length >= 2 && cross(chain[chain.length - 2]!, chain[chain.length - 1]!, point) <= 0) chain.pop();
      chain.push(point);
    }
    return chain.slice(0, -1);
  };
  return [...half(sorted), ...half([...sorted].reverse())];
}

/** Whether the segment from `a` to `b` meets the convex `shape`: a side of either that keeps all of the other on its far side tells them apart. */
function meets(a: Point, b: Point, shape: readonly Point[]): boolean {
  for (let i = 0; i < shape.length; i++) {
    const [from, to] = [shape[i]!, shape[(i + 1) % shape.length]!];
    if (cross(from, to, a) < 0 && cross(from, to, b) < 0) return false;
  }
  const sides = shape.map((point) => cross(a, b, point));
  if (!sides.some((side) => side >= 0) || !sides.some((side) => side <= 0)) return false;
  const [left, right] = [Math.min(...shape.map(({ x }) => x)), Math.max(...shape.map(({ x }) => x))];
  const [top, bottom] = [Math.min(...shape.map(({ y }) => y)), Math.max(...shape.map(({ y }) => y))];
  return Math.max(a.x, b.x) >= left && Math.min(a.x, b.x) <= right && Math.max(a.y, b.y) >= top && Math.min(a.y, b.y) <= bottom;
}

const distance = ({ p1, p2 }: WallSegment, point: Point): number => {
  const [dx, dy] = [p2.x - p1.x, p2.y - p1.y];
  const along = Math.min(1, Math.max(0, ((point.x - p1.x) * dx + (point.y - p1.y) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(p1.x + along * dx - point.x, p1.y + along * dy - point.y);
};

/**
 * The walls that can change what players see in `box`: those that stand between it and something that lights it or looks
 * at it (`sources`), within its range. No line from a source to a place in the box leaves the hull of both, so every
 * other wall may stay unsaid.
 */
export function wallsBetween(walls: readonly WallSegment[], sources: readonly Source[], box: WorldBox): WallSegment[] {
  const shapes = sources.map((source) => ({ ...source, shape: hull([...source.from, ...cornersOf(box)]) }));
  return walls.filter((wall) => shapes.some(({ from, range, shape }) => meets(wall.p1, wall.p2, shape) && from.some((point) => distance(wall, point) <= range)));
}

/** Whether two boxes meet. */
export const boxesMeet = (a: WorldBox, b: WorldBox): boolean => a.x <= b.x + b.width && b.x <= a.x + a.width && a.y <= b.y + b.height && b.y <= a.y + a.height;
