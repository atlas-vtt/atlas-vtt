import type { EdgeKind, EdgeRun, GrayImage, PageEdges } from '../scanTypes';

/**
 * A statblock's box is told from the page by its border or by its fill: a thin dark line, or a step
 * in luminance where the fill begins. Both show as long straight runs of pixels that differ from
 * the pixels a little to either side.
 */

const KINDS: readonly EdgeKind[] = ['dip', 'up', 'down'];
/** How much darker than both sides a line's pixel is. */
const DIP = 10;
/** How much the two sides differ across a step. */
const STEP = 22;
/** A run goes on over at most this many pixels that show no edge (text or art across the line). */
const GAP = 6;
/** How far to either side the pixel is compared. */
const REACH = 3;
/** A box's sides are sought only among lines at least this long. */
const VERTICAL_MIN_LENGTH = 70;
/** A box's top and bottom are sought only among lines at least this long. */
const HORIZONTAL_MIN_LENGTH = 120;

function isEdge(kind: EdgeKind, value: number, left: number, right: number): boolean {
  if (kind === 'dip') return left - value >= DIP && right - value >= DIP;
  return kind === 'up' ? right - left >= STEP : left - right >= STEP;
}

/**
 * The vertical edge runs of a picture, column by column and unmerged: a line two pixels wide gives
 * two runs side by side. A run that reaches the bottom of the picture ends there; `minLength` is the
 * shortest run that counts, in pixels.
 */
export function edgeRuns(image: GrayImage, minLength = VERTICAL_MIN_LENGTH): EdgeRun[] {
  const { width, height, data } = image;
  const out: EdgeRun[] = [];
  for (let x = REACH; x < width - REACH; x++) {
    for (const kind of KINDS) {
      let start = -1;
      let last = -1;
      for (let y = 0; y <= height; y++) {
        const i = y * width + x;
        const on = y < height && isEdge(kind, data[i] ?? 0, data[i - REACH] ?? 0, data[i + REACH] ?? 0);
        if (on) {
          if (start < 0) start = y;
          last = y;
        } else if (start >= 0 && (y - last > GAP || y === height)) {
          if (last - start >= minLength) out.push({ x0: x, x1: x, y0: start, y1: last, kind });
          start = -1;
        }
      }
    }
  }
  return out;
}

/** The picture mirrored at its diagonal, so that rows become columns. */
export function transpose(image: GrayImage): GrayImage {
  const { width, height, data } = image;
  const turned = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) turned[x * height + y] = data[y * width + x] ?? 0;
  }
  return { width: height, height: width, data: turned };
}

/** The long straight edges of a page raster of `scale` pixels per page unit, both ways. */
export function pageEdges(image: GrayImage, scale: number): PageEdges {
  const horizontal = edgeRuns(transpose(image), HORIZONTAL_MIN_LENGTH)
    .map((run): EdgeRun => ({ x0: run.y0, x1: run.y1, y0: run.x0, y1: run.x1, kind: run.kind }));
  return { scale, width: image.width, height: image.height, vertical: edgeRuns(image), horizontal };
}
