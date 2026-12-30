import type { Rect } from '../geometry/rect';
import type { Mask } from '../cutOut/cutOut';

/**
 * A figure's outline, traced from how much of each pixel is the figure: closed lines where it is half there, between
 * the pixels, so a line drawn large stays smooth. Pure.
 */

/** A pixel that is this much figure, of 255, lies inside: a wing or a wisp of smoke fades out past half. */
const INSIDE = 96;
/** An island or a hole smaller than this share of the largest outline is a speck, which would only glitter. */
const LEAST_PART = 0.004;
/** How far, in pixels, a line may leave the traced one to spare points. */
const TOLERANCE = 0.3;

type Point = readonly [x: number, y: number];

/** The share of the way from `a` to `b` at which the figure begins. */
const between = (a: number, b: number): number => (a === b ? 0.5 : (INSIDE - a) / (b - a));

/**
 * Which sides of a cell (0 top, 1 right, 2 bottom, 3 left) a line goes in and out by, by which of its corners lie
 * inside (1 top left, 2 top right, 4 bottom right, 8 bottom left): the figure always at the line's left.
 */
const CELLS: readonly (readonly (readonly [from: number, to: number])[])[] = [
  [], [[3, 0]], [[0, 1]], [[3, 1]], [[1, 2]], [[3, 0], [1, 2]], [[0, 2]], [[3, 2]],
  [[2, 3]], [[2, 0]], [[0, 1], [2, 3]], [[2, 1]], [[1, 3]], [[1, 0]], [[0, 3]], [],
];

/** The closed lines around the figure, a clear border around the image taken as given, so a figure cut by it is closed along it. */
function traced({ width, height, data }: Mask): Point[][] {
  const at = (x: number, y: number): number => (x < 0 || y < 0 || x >= width || y >= height ? 0 : data[y * width + x]!);
  const across = width + 1;
  // Each side of a cell between pixel middles is named once: the horizontal ones first, then the upright ones.
  const upright = across * (height + 2);
  const next = new Map<number, number>();
  const points = new Map<number, Point>();
  for (let y = -1; y < height; y++) {
    for (let x = -1; x < width; x++) {
      const [tl, tr, br, bl] = [at(x, y), at(x + 1, y), at(x + 1, y + 1), at(x, y + 1)];
      const cell = (tl >= INSIDE ? 1 : 0) | (tr >= INSIDE ? 2 : 0) | (br >= INSIDE ? 4 : 0) | (bl >= INSIDE ? 8 : 0);
      if (cell === 0 || cell === 15) continue;
      const top = (y + 1) * across + x + 1;
      const left = upright + (y + 1) * (across + 1) + x + 1;
      const sides = [top, left + 1, top + across, left];
      const crossing = (side: number): number => {
        const name = sides[side]!;
        if (!points.has(name)) points.set(name, side === 0 ? [x + between(tl, tr), y] : side === 1 ? [x + 1, y + between(tr, br)] : side === 2 ? [x + between(bl, br), y + 1] : [x, y + between(tl, bl)]);
        return name;
      };
      for (const [from, to] of CELLS[cell]!) next.set(crossing(from), crossing(to));
    }
  }
  const lines: Point[][] = [];
  for (const start of [...next.keys()]) {
    const line: Point[] = [];
    for (let side: number | undefined = start; side !== undefined && next.has(side);) {
      line.push(points.get(side)!);
      const following: number | undefined = next.get(side);
      next.delete(side);
      side = following;
    }
    if (line.length > 2) lines.push(line);
  }
  return lines;
}

function areaOf(line: readonly Point[]): number {
  let twice = 0;
  for (let at = 0; at < line.length; at++) {
    const [[x0, y0], [x1, y1]] = [line[at]!, line[(at + 1) % line.length]!];
    twice += x0 * y1 - x1 * y0;
  }
  return Math.abs(twice) / 2;
}

/** `line` without the points that lie on the way between their neighbours. */
export function simplified(line: readonly Point[], tolerance: number): Point[] {
  const kept = new Set([0, line.length - 1]);
  const open: [number, number][] = [[0, line.length - 1]];
  for (let part = open.pop(); part; part = open.pop()) {
    const [from, to] = part;
    const [[ax, ay], [bx, by]] = [line[from]!, line[to]!];
    const length = Math.hypot(bx - ax, by - ay);
    let [farthest, away] = [-1, tolerance];
    for (let at = from + 1; at < to; at++) {
      const [x, y] = line[at]!;
      const off = length === 0 ? Math.hypot(x - ax, y - ay) : Math.abs((bx - ax) * (ay - y) - (ax - x) * (by - ay)) / length;
      if (off > away) [farthest, away] = [at, off];
    }
    if (farthest < 0) continue;
    kept.add(farthest);
    open.push([from, farthest], [farthest, to]);
  }
  return line.filter((_, at) => kept.has(at));
}

/** The outline of the figure `mask` shows of `area` of a page, as an SVG path in page points; empty for no figure. */
export function outlinePath(mask: Mask, area: Rect): string {
  const lines = traced(mask);
  const areas = lines.map(areaOf);
  const least = Math.max(0, ...areas) * LEAST_PART;
  const [across, down] = [(area[2] - area[0]) / mask.width, (area[3] - area[1]) / mask.height];
  // A pixel's value stands for its middle.
  const place = ([x, y]: Point): string => `${(area[0] + (x + 0.5) * across).toFixed(2)} ${(area[1] + (y + 0.5) * down).toFixed(2)}`;
  return lines.flatMap((line, at) => (areas[at]! < least ? [] : [`M${simplified(line, TOLERANCE).map(place).join('L')}Z`])).join('');
}

/** The box around an outline; `null` for none. */
export function outlineBounds(outline: string): Rect | null {
  const points = [...outline.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)];
  if (points.length === 0) return null;
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [, x, y] of points) {
    [x0, y0] = [Math.min(x0, Number(x)), Math.min(y0, Number(y))];
    [x1, y1] = [Math.max(x1, Number(x)), Math.max(y1, Number(y))];
  }
  return [x0, y0, x1, y1];
}
