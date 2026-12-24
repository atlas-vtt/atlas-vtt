import type { Rect } from '../geometry/rect';
import { roundedOutline, type Corner, type Point } from './roundedOutline';
import { ROOM, roomed, type Box, type Room } from './shapeRoom';

/**
 * A highlight's line boxes as the shapes a modern reader draws: each run of lines that follow one another in a column is
 * one outline, its lines meeting halfway between them, every corner rounded, outward where the outline turns out and
 * inward where a shorter line meets a longer one. Pure, in page points; what is stored stays the line boxes.
 */

/** The share of a line's height a corner is rounded by: the same against the text at every zoom. */
export const CORNER_SHARE = 0.25;
/** A box this much taller than wide is a line of turned text, which keeps a rounded box of its own. */
const TURNED = 3;

export interface HighlightShape {
  /** The outline as an SVG path, in page points. */
  readonly path: string;
  /** The outline with its arcs as short straight steps, for a press and for its area. */
  readonly outline: readonly Point[];
  readonly corners: readonly Corner[];
  readonly bounds: Rect;
}

/** A line's box: the boxes of one line merged. */
type Line = Box;

const height = (line: Line): number => line.y1 - line.y0;
const overlapX = (a: Line, b: Line): number => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);

/** The boxes, each in order and of some size. */
function boxesOf(rects: readonly Rect[]): Line[] {
  return rects
    .map(([a, b, c, d]) => ({ x0: Math.min(a, c), y0: Math.min(b, d), x1: Math.max(a, c), y1: Math.max(b, d) }))
    .filter((box) => box.x1 > box.x0 && box.y1 > box.y0)
    .sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);
}

/** The boxes merged where they lie on one line beside one another. */
function linesOf(boxes: readonly Line[]): Line[] {
  const lines: Line[] = [];
  for (const box of boxes) {
    const same = lines.find((line) => {
      const sharedY = Math.min(line.y1, box.y1) - Math.max(line.y0, box.y0);
      const gapX = Math.max(line.x0, box.x0) - Math.min(line.x1, box.x1);
      return sharedY >= 0.5 * Math.min(height(line), height(box)) && gapX <= 0.5 * Math.min(height(line), height(box));
    });
    if (same) Object.assign(same, { x0: Math.min(same.x0, box.x0), y0: Math.min(same.y0, box.y0), x1: Math.max(same.x1, box.x1), y1: Math.max(same.y1, box.y1) });
    else lines.push({ ...box });
  }
  return lines;
}

/** The lines in runs: a line goes on the run whose last line it follows in a column, below it and sharing some of its width. */
function runsOf(lines: readonly Line[]): Line[][] {
  const runs: Line[][] = [];
  for (const line of [...lines].sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0)) {
    const run = runs.find((each) => {
      const last = each.at(-1);
      if (!last) return false;
      const below = line.y0 > last.y0 + 0.5 * height(last);
      const near = line.y0 - last.y1 <= 0.8 * Math.min(height(last), height(line));
      return below && near && overlapX(last, line) > 0;
    });
    if (run) run.push(line);
    else runs.push([line]);
  }
  return runs;
}

/** The run's lines widened to meet halfway between them: no gap and no overlap, so no line shows where two meet. */
function widened(run: readonly Line[]): Line[] {
  return run.map((line, at) => {
    const above = run[at - 1];
    const below = run[at + 1];
    return { x0: line.x0, x1: line.x1, y0: above ? (above.y1 + line.y0) / 2 : line.y0, y1: below ? (line.y1 + below.y0) / 2 : line.y1 };
  });
}

/** The corners of the run's outline, clockwise from its top left, with no two at one place and none along a straight edge. */
function cornersOf(rows: readonly Line[]): Point[] {
  const right: Point[] = [];
  const left: Point[] = [];
  for (const row of rows) {
    right.push([row.x1, row.y0], [row.x1, row.y1]);
    left.push([row.x0, row.y0], [row.x0, row.y1]);
  }
  // From the top left: the left side upward ends there.
  const up = left.reverse();
  const points = [...up.slice(-1), ...right, ...up.slice(0, -1)];
  const distinct = points.filter((point, at) => {
    const next = points[(at + 1) % points.length];
    return !next || next[0] !== point[0] || next[1] !== point[1];
  });
  return distinct.filter((point, at) => {
    const before = distinct[(at - 1 + distinct.length) % distinct.length];
    const after = distinct[(at + 1) % distinct.length];
    if (!before || !after) return true;
    return !((before[0] === point[0] && point[0] === after[0]) || (before[1] === point[1] && point[1] === after[1]));
  });
}

function shapeOf(rows: readonly Line[], radius: number, others: readonly Line[] = []): HighlightShape {
  const corners = cornersOf(rows);
  // A corner turned in rounds into the space past it: not where another highlight's box stands there.
  const drawn = roundedOutline(corners, radius, ([x0, y0, x1, y1]) => others.some((other) => Math.min(x1, other.x1) - Math.max(x0, other.x0) > 1e-9 && Math.min(y1, other.y1) - Math.max(y0, other.y0) > 1e-9));
  return { ...drawn, bounds: [Math.min(...rows.map((row) => row.x0)), rows[0]?.y0 ?? 0, Math.max(...rows.map((row) => row.x1)), rows.at(-1)?.y1 ?? 0] };
}

/**
 * The shapes a highlight's line boxes (page points) are drawn as: one per run of lines, with `room` around its text short
 * of halfway to `others` (the boxes of the page's other highlights), and one rounded box per line of turned text.
 */
export function highlightShapes(rects: readonly Rect[], room: Room = ROOM, others: readonly Rect[] = []): HighlightShape[] {
  const boxes = boxesOf(rects);
  const turned = boxes.filter((box) => height(box) > TURNED * (box.x1 - box.x0));
  const shapes = turned.map((box) => shapeOf([box], CORNER_SHARE * (box.x1 - box.x0)));
  const runs = runsOf(linesOf(boxes.filter((box) => !turned.includes(box))));
  // In no order: they only stop the room.
  const beside = others.map(([a, b, c, d]): Line => ({ x0: Math.min(a, c), y0: Math.min(b, d), x1: Math.max(a, c), y1: Math.max(b, d) }));
  for (const run of runs) {
    const rows = widened(run);
    // This highlight's other runs and turned lines stand beside this one as another highlight's would.
    const elsewhere = [...beside, ...turned, ...runs.filter((each) => each !== run).flat()];
    shapes.push(shapeOf(roomed(rows, Math.min(...run.map(height)), room, elsewhere), CORNER_SHARE * Math.min(...rows.map(height)), elsewhere));
  }
  return shapes;
}

/** Whether `point` lies in one of `shapes`, as a press on a highlight is taken. */
export function shapesHold(shapes: readonly HighlightShape[], point: { readonly x: number; readonly y: number }): boolean {
  return shapes.some((shape) => {
    const [x0, y0, x1, y1] = shape.bounds;
    if (point.x < x0 || point.x > x1 || point.y < y0 || point.y > y1) return false;
    let inside = false;
    const { outline } = shape;
    for (let at = 0, before = outline.length - 1; at < outline.length; before = at++) {
      const [ax, ay] = outline[at] ?? [0, 0];
      const [bx, by] = outline[before] ?? [0, 0];
      if (ay > point.y !== by > point.y && point.x < ((bx - ax) * (point.y - ay)) / (by - ay) + ax) inside = !inside;
    }
    return inside;
  });
}
