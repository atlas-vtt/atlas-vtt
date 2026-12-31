import type { Mask } from '../cutOut';
import type { Stroke } from '../work/cutProtocol';
import { toView, type FigureView } from './figureView';
import { CELL, cellsOf } from './gridMask';
import { MASK_SIZE, type HintPoint } from './network/hints';

/**
 * The user's corrections of a mask: "this too" (`keep`) and "not this". Whatever the network makes of them, where a stroke
 * was made it wins, until a later one crosses it; and the one only ever adds, the other only ever takes away, so a stroke
 * at one end cannot spoil the other.
 */

/** Places of a stroke the network is told of: enough to say how far it goes. */
const TOLD = 3;

/** The points of a stroke that say most: its ends and what lies between. */
export function hintPoints({ keep, points }: Stroke, view: FigureView): HintPoint[] {
  const count = Math.floor(points.length / 2);
  const picked = count <= TOLD ? Array.from({ length: count }, (_, index) => index) : Array.from({ length: TOLD }, (_, index) => Math.round((index * (count - 1)) / (TOLD - 1)));
  return picked.map((index) => {
    const [x, y] = toView(view, points[index * 2] ?? 0, points[index * 2 + 1] ?? 0);
    return { x, y, figure: keep };
  });
}

/** Whether some of a stroke lies where the network does not look. */
export function reachesPast({ points }: Stroke, { area: [x0, y0, x1, y1] }: FigureView): boolean {
  return points.some((value, at) => (at % 2 === 0 ? value < x0 || value >= x1 : value < y0 || value >= y1));
}

/** `mask` with every stroke drawn over it, in order. */
export function drawStrokes(mask: Mask, strokes: readonly Stroke[]): Mask {
  const { width, height } = mask;
  const data = mask.data.slice();
  for (const { keep, radius, points } of strokes) for (let at = 0; at + 1 < points.length; at += 2) {
    const [px, py] = [points[at] ?? 0, points[at + 1] ?? 0];
    for (let y = Math.max(0, Math.floor(py - radius)); y <= Math.min(height - 1, py + radius); y++) {
      for (let x = Math.max(0, Math.floor(px - radius)); x <= Math.min(width - 1, px + radius); x++) {
        if (Math.hypot(x - px, y - py) <= radius) data[y * width + x] = keep ? 255 : 0;
      }
    }
  }
  return { width, height, data };
}

/**
 * `before` where the network leaves it as it is, to the pixel, and `found` where it changed its mind the way the stroke
 * says. `was` and `is` are its masks before and after, `found` the latter as a mask of the image. An `exact` outline, the
 * book's own, is not changed by the breadth of a cell.
 */
export function changedMask(before: Mask, found: Mask, stroke: Stroke, was: Float32Array, is: Float32Array, view: FigureView, exact: boolean): Mask {
  const { across, down } = cellsOf(view);
  const [left, top, right, bottom] = view.area;
  const data = before.data.slice();
  const side = CELL / view.scale;
  const changed = changedCells(stroke, was, is, view);
  const cells = exact ? meantChanges(changed, stroke, view) : changed;
  for (let row = 0; row < down; row++) for (let column = 0; column < across; column++) {
    if (!cells[row * MASK_SIZE + column]) continue;
    // A cell more all around, where the new edge runs out.
    for (let y = Math.max(top, Math.floor(top + (row - 1) * side)); y < Math.min(bottom, top + (row + 2) * side); y++) {
      for (let x = Math.max(left, Math.floor(left + (column - 1) * side)); x < Math.min(right, left + (column + 2) * side); x++) {
        const at = y * before.width + x;
        data[at] = stroke.keep ? Math.max(data[at] ?? 0, found.data[at] ?? 0) : Math.min(data[at] ?? 0, found.data[at] ?? 0);
      }
    }
  }
  return { ...before, data };
}

const AROUND_CELL = [-1, 0, 1].flatMap((down) => [-1, 0, 1].map((across) => down * MASK_SIZE + across));

/** The cells that changed the way the stroke says, as ones. */
function changedCells({ keep }: Stroke, was: Float32Array, is: Float32Array, view: FigureView): Uint8Array {
  const { across, down } = cellsOf(view);
  const changed = new Uint8Array(MASK_SIZE * MASK_SIZE);
  for (let row = 0; row < down; row++) for (let column = 0; column < across; column++) {
    const cell = row * MASK_SIZE + column;
    const [then, now] = [(was[cell] ?? 0) > 0, (is[cell] ?? 0) > 0];
    if (then !== now && now === keep) changed[cell] = 1;
  }
  return changed;
}

/**
 * Of the changes those that are no redrawing of an outline, which the network does each time, a cell further in or out:
 * far from the stroke what is thicker than that, and at the stroke all that hangs together with it.
 */
function meantChanges(changed: Uint8Array, stroke: Stroke, view: FigureView): Uint8Array {
  const meant = new Uint8Array(changed.length);
  const spread: number[] = [];
  const mean = (cell: number): void => {
    if (!changed[cell] || meant[cell]) return;
    meant[cell] = 1;
    spread.push(cell);
  };
  for (let at = 0; at + 1 < stroke.points.length; at += 2) {
    const [x, y] = toView(view, stroke.points[at] ?? 0, stroke.points[at + 1] ?? 0);
    const middle = Math.min(MASK_SIZE - 2, Math.max(1, Math.floor(y / CELL))) * MASK_SIZE + Math.min(MASK_SIZE - 2, Math.max(1, Math.floor(x / CELL)));
    for (const step of AROUND_CELL) mean(middle + step);
  }
  for (let cell = spread.pop(); cell !== undefined; cell = spread.pop()) for (const step of AROUND_CELL) mean(cell + step);
  changed.forEach((_, cell) => {
    if (AROUND_CELL.every((step) => changed[cell + step])) for (const step of AROUND_CELL) for (const further of AROUND_CELL) {
      if (changed[cell + step + further]) meant[cell + step + further] = 1;
    }
  });
  return meant;
}
