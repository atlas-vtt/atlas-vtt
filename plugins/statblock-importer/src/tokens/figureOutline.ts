import type { Rect } from '../geometry/rect';
import type { Mask } from '../cutOut/cutOut';

/**
 * A figure's outline, traced from how much of each pixel is the figure: closed lines where it is half there, between
 * the pixels, so a line drawn large stays smooth. Pure.
 */

/** A pixel that is this much figure, of 255, lies inside: a wing or a wisp of smoke fades out past half. */
export const INSIDE = 96;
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
  const across = width + 1;
  const upright = across * (height + 2);
  const totalEdges = upright + (across + 1) * (height + 1);
  // Typed arrays replace JS Maps for O(1) marching-squares lookup without per-edge object allocation.
  const next = new Int32Array(totalEdges).fill(-1);
  const px = new Float32Array(totalEdges);
  const py = new Float32Array(totalEdges);
  const active: number[] = [];

  for (let y = -1; y < height; y++) {
    const yValid = y >= 0;
    const yNextValid = y + 1 < height;
    const row = y * width;
    const nextRow = row + width;
    const topBase = (y + 1) * across + 1;
    const leftBase = upright + (y + 1) * (across + 1) + 1;
    for (let x = -1; x < width; x++) {
      const xValid = x >= 0;
      const xNextValid = x + 1 < width;
      const tl = yValid && xValid ? data[row + x]! : 0;
      const tr = yValid && xNextValid ? data[row + x + 1]! : 0;
      const br = yNextValid && xNextValid ? data[nextRow + x + 1]! : 0;
      const bl = yNextValid && xValid ? data[nextRow + x]! : 0;
      const cell = (tl >= INSIDE ? 1 : 0) | (tr >= INSIDE ? 2 : 0) | (br >= INSIDE ? 4 : 0) | (bl >= INSIDE ? 8 : 0);
      if (cell === 0 || cell === 15) continue;
      const top = topBase + x;
      const left = leftBase + x;
      const segments = CELLS[cell]!;
      for (let s = 0; s < segments.length; s++) {
        const [fromSide, toSide] = segments[s]!;
        const edgeOf = (side: number): number => {
          const id = side === 0 ? top : side === 1 ? left + 1 : side === 2 ? top + across : left;
          if (side === 0) { px[id] = x + between(tl, tr); py[id] = y; }
          else if (side === 1) { px[id] = x + 1; py[id] = y + between(tr, br); }
          else if (side === 2) { px[id] = x + between(bl, br); py[id] = y + 1; }
          else { px[id] = x; py[id] = y + between(tl, bl); }
          return id;
        };
        const fromId = edgeOf(fromSide);
        const toId = edgeOf(toSide);
        if (next[fromId] === -1) active.push(fromId);
        next[fromId] = toId;
      }
    }
  }
  const lines: Point[][] = [];
  for (let i = 0; i < active.length; i++) {
    const start = active[i]!;
    if (next[start] === -1) continue;
    const line: Point[] = [];
    for (let side = start; side !== -1 && next[side] !== -1;) {
      line.push([px[side]!, py[side]!]);
      const following = next[side]!;
      next[side] = -1;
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
  const kept = new Uint8Array(line.length);
  kept[0] = 1;
  kept[line.length - 1] = 1;
  const open: number[] = [0, line.length - 1];
  while (open.length > 0) {
    const to = open.pop()!;
    const from = open.pop()!;
    const [ax, ay] = line[from]!;
    const [bx, by] = line[to]!;
    const dx = bx - ax;
    const dy = by - ay;
    const length = Math.hypot(dx, dy);
    let farthest = -1;
    let away = tolerance;
    for (let at = from + 1; at < to; at++) {
      const [x, y] = line[at]!;
      const off = length === 0 ? Math.hypot(x - ax, y - ay) : Math.abs(dx * (ay - y) - (ax - x) * dy) / length;
      if (off > away) { farthest = at; away = off; }
    }
    if (farthest < 0) continue;
    kept[farthest] = 1;
    open.push(from, farthest, farthest, to);
  }
  const out: Point[] = [];
  for (let at = 0; at < line.length; at++) if (kept[at]) out.push(line[at]!);
  return out;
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

/** Traces an outline directly from RGBA bytes (downsampled to `maxSide`), avoiding any canvas or GPU readback on the main thread. */
export function outlineOfRgba(rgba: Uint8ClampedArray, width: number, height: number, area: Rect, maxSide = 512): string {
  if (width === 0 || height === 0) return '';
  const scale = Math.min(1, maxSide / Math.max(width, height, 1));
  const w = Math.max(1, Math.round(width * scale));
  const h = Math.max(1, Math.round(height * scale));
  const data = new Uint8Array(w * h);
  if (w === width && h === height) {
    for (let i = 0, a = 3; i < data.length; i++, a += 4) data[i] = rgba[a]!;
  } else {
    const sx = width / w;
    const sy = height / h;
    for (let y = 0; y < h; y++) {
      const y0 = Math.floor(y * sy);
      const y1 = Math.min(height, Math.max(y0 + 1, Math.ceil((y + 1) * sy)));
      for (let x = 0; x < w; x++) {
        const x0 = Math.floor(x * sx);
        const x1 = Math.min(width, Math.max(x0 + 1, Math.ceil((x + 1) * sx)));
        let sum = 0;
        let count = 0;
        for (let py = y0; py < y1; py++) {
          const row = py * width;
          for (let px = x0; px < x1; px++) { sum += rgba[(row + px) * 4 + 3]!; count++; }
        }
        data[y * w + x] = (sum / count + 0.5) | 0;
      }
    }
  }
  return outlinePath({ width: w, height: h, data }, area);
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
