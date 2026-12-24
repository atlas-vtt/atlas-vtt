import { containsRect, rectArea, rectHeight, rectWidth, type Rect } from '../geometry/rect';

/**
 * Boxes: statblocks and sidebars sit on filled or outlined shapes. A vector shape that encloses
 * text on at least `MIN_CONTAINER_LINES` baselines is cut out as a region of its own, so a boxed
 * statblock spanning both columns reads as one region. Larger shapes are tried first and claim
 * their text, so a box's header bar inside it does not become a second container. Shapes covering
 * nearly the whole page are backgrounds, and three or more shapes of one width stacked close
 * together are a table's row stripes (a rolled table), never boxes.
 */

export const MIN_CONTAINER_LINES = 3;
export const BACKGROUND_COVER = 0.9;
const MIN_WIDTH = 30;
const MIN_HEIGHT = 20;
const TOLERANCE = 1;

export interface PlacedText {
  readonly bbox: Rect;
  readonly baseline: number;
}

function sameBox(a: Rect, b: Rect): boolean {
  return a.every((value, index) => Math.abs(value - (b[index] ?? 0)) <= TOLERANCE);
}

const STRIPE_EDGE = 1.5;
const MIN_STRIPES = 3;

/** Shapes that are row stripes: in a stack of at least three of one width, each close to the next. */
export function tableStripes(shapes: readonly Rect[]): Set<Rect> {
  const stripes = new Set<Rect>();
  const used = new Set<Rect>();
  for (const shape of shapes) {
    if (used.has(shape)) continue;
    const stack = shapes
      .filter((other) => Math.abs(other[0] - shape[0]) <= STRIPE_EDGE && Math.abs(other[2] - shape[2]) <= STRIPE_EDGE)
      .sort((a, b) => a[1] - b[1]);
    let run: Rect[] = [];
    const close = (): void => {
      if (run.length >= MIN_STRIPES) for (const stripe of run) stripes.add(stripe);
      run = [];
    };
    for (const item of stack) {
      used.add(item);
      const last = run[run.length - 1];
      const near = last && item[1] - last[3] <= 2 * Math.max(rectHeight(item), rectHeight(last)) && item[1] >= last[3] - STRIPE_EDGE;
      if (!near) close();
      run.push(item);
    }
    close();
  }
  return stripes;
}

export interface Containers {
  /** Boxes, top to bottom. */
  readonly boxes: readonly Rect[];
  /** For each text, the index of the box that claimed it, or `null` for the page's flow. */
  readonly owner: readonly (number | null)[];
}

export function findContainers(shapes: readonly Rect[], texts: readonly PlacedText[], width: number, height: number): Containers {
  const pageArea = width * height;
  const candidates: Rect[] = [];
  const stripes = tableStripes(shapes);
  for (const shape of shapes) {
    if (stripes.has(shape)) continue;
    if (rectWidth(shape) < MIN_WIDTH || rectHeight(shape) < MIN_HEIGHT) continue;
    if (rectArea(shape) >= BACKGROUND_COVER * pageArea) continue;
    if (!candidates.some((known) => sameBox(known, shape))) candidates.push(shape);
  }
  candidates.sort((a, b) => rectArea(b) - rectArea(a));
  const claims: { box: Rect; texts: number[] }[] = [];
  const claimed = new Set<number>();
  for (const candidate of candidates) {
    const inside = texts.flatMap((text, index) => (!claimed.has(index) && containsRect(candidate, text.bbox, TOLERANCE) ? [index] : []));
    const baselines = new Set(inside.map((index) => Math.round(texts[index]?.baseline ?? 0)));
    if (baselines.size < MIN_CONTAINER_LINES) continue;
    for (const index of inside) claimed.add(index);
    claims.push({ box: candidate, texts: inside });
  }
  claims.sort((a, b) => a.box[1] - b.box[1] || a.box[0] - b.box[0]);
  const owner: (number | null)[] = texts.map(() => null);
  claims.forEach((claim, box) => {
    for (const index of claim.texts) owner[index] = box;
  });
  return { boxes: claims.map((claim) => claim.box), owner };
}
