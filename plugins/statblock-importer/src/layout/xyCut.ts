import { rectCentre, rectWidth, unionAll, type Rect } from '../geometry/rect';

/**
 * Reading order by a recursive XY-cut that looks for column gutters first. Items wider than 60 %
 * of the node (full-width headings, boxes across both columns) are set aside before the gutter is
 * looked for; they and anything else crossing the gutter cut the columns into sections: the
 * columns above such an item are read before it, the columns below after it. Gaps without a
 * column on either side (a table's cells, a bullet) are no gutter, so a table stays in rows. Each
 * leaf is a column segment read top to bottom.
 */

export interface CutOptions {
  /** A column is at least this wide (points). */
  readonly minColumnWidth: number;
  /** A gutter is at least this wide (points). */
  readonly minGutter: number;
}

interface Gutter {
  readonly x0: number;
  readonly x1: number;
}

interface Boxed {
  readonly bbox: Rect;
}

const MAX_DEPTH = 16;
/** Wider items are full-width (a heading, a box across both columns); a box on one column is narrower. */
const SPANNING_SHARE = 0.6;
/** A gutter may be crossed by items covering this share of the node's height. */
const MAX_CROSSING = 0.12;
/** Each column holds text of at least this share of the node's height (a column may be mostly art). */
const MIN_SIDE_HEIGHT = 0.05;

export function readingOrder<T extends Boxed>(items: readonly T[], options: CutOptions): T[][] {
  return order(items, options, 0);
}

function order<T extends Boxed>(items: readonly T[], options: CutOptions, depth: number): T[][] {
  if (items.length === 0) return [];
  const node = unionAll(items.map((item) => item.bbox));
  const gutter = node && depth < MAX_DEPTH ? findGutter(items, node, options) : null;
  if (!gutter) return [[...items]];
  const isLeft = (item: T): boolean => item.bbox[2] <= gutter.x0 + 0.5;
  const isRight = (item: T): boolean => item.bbox[0] >= gutter.x1 - 0.5;
  const spanning = items.filter((item) => !isLeft(item) && !isRight(item)).sort((a, b) => a.bbox[1] - b.bbox[1]);
  let left = items.filter(isLeft);
  let right = items.filter((item) => !isLeft(item) && isRight(item));
  const result: T[][] = [];
  let run: T[] = [];
  for (const item of spanning) {
    const top = item.bbox[1];
    const above = (side: T[]): T[] => side.filter((other) => rectCentre(other.bbox)[1] < top);
    const takeLeft = above(left);
    const takeRight = above(right);
    if (takeLeft.length || takeRight.length) {
      if (run.length) result.push(run);
      run = [];
      result.push(...order(takeLeft, options, depth + 1), ...order(takeRight, options, depth + 1));
      left = left.filter((other) => !takeLeft.includes(other));
      right = right.filter((other) => !takeRight.includes(other));
    }
    run.push(item);
  }
  if (run.length) result.push(run);
  result.push(...order(left, options, depth + 1), ...order(right, options, depth + 1));
  return result;
}

/**
 * The gutter: an interval between two neighbouring item edges, at least `minGutter` wide, that
 * narrow items cross for at most `MAX_CROSSING` of the node's height (a centred watermark or a
 * caption may cross it; they then separate sections), with a column on each side: at least
 * `minColumnWidth` wide, two items and `MIN_SIDE_HEIGHT` of the node's height of text. Of several,
 * the least crossed, then the widest.
 */
export function findGutter(items: readonly Boxed[], node: Rect, options: CutOptions): Gutter | null {
  const narrow = items.filter((item) => rectWidth(item.bbox) <= SPANNING_SHARE * rectWidth(node));
  if (narrow.length < 4) return null;
  const nodeHeight = Math.max(1, node[3] - node[1]);
  const edges = [...new Set(narrow.flatMap((item) => [item.bbox[0], item.bbox[2]]))].sort((a, b) => a - b);
  let best: { gutter: Gutter; crossing: number } | null = null;
  for (let i = 0; i + 1 < edges.length; i++) {
    const gutter = { x0: edges[i] ?? 0, x1: edges[i + 1] ?? 0 };
    if (gutter.x1 - gutter.x0 < options.minGutter) continue;
    const crossing = narrow.reduce((sum, item) => (item.bbox[0] < gutter.x1 && item.bbox[2] > gutter.x0 ? sum + item.bbox[3] - item.bbox[1] : sum), 0);
    if (crossing > MAX_CROSSING * nodeHeight || !hasColumns(narrow, node, gutter, options, nodeHeight)) continue;
    if (!best || crossing < best.crossing || (crossing === best.crossing && gutter.x1 - gutter.x0 > best.gutter.x1 - best.gutter.x0)) best = { gutter, crossing };
  }
  return best?.gutter ?? null;
}

function hasColumns(items: readonly Boxed[], node: Rect, gutter: Gutter, options: CutOptions, nodeHeight: number): boolean {
  const left = items.filter((item) => item.bbox[2] <= gutter.x0 + 0.5);
  const right = items.filter((item) => item.bbox[0] >= gutter.x1 - 0.5);
  const height = (side: readonly Boxed[]): number => side.reduce((sum, item) => sum + item.bbox[3] - item.bbox[1], 0);
  return gutter.x0 - node[0] >= options.minColumnWidth && node[2] - gutter.x1 >= options.minColumnWidth
    && left.length >= 2 && right.length >= 2
    && height(left) >= MIN_SIDE_HEIGHT * nodeHeight && height(right) >= MIN_SIDE_HEIGHT * nodeHeight;
}
