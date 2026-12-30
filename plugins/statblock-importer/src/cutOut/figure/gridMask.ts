import type { Rect } from '../../geometry/rect';
import { MASK_SIZE } from './network/hints';
import { INPUT_SIZE } from './network/imageEncoder';

/**
 * Masks as the network gives them: a logit for each of `MASK_SIZE` squared cells, above zero where the figure is. Cells
 * outside the view (below or right of it) count for nothing.
 */

/** Pixels of the network's picture to a cell. */
export const CELL = INPUT_SIZE / MASK_SIZE;

export interface ViewSize {
  readonly width: number;
  readonly height: number;
}

export const cellsOf = ({ width, height }: ViewSize): { readonly across: number; readonly down: number } => ({
  across: Math.min(MASK_SIZE, Math.max(1, Math.round(width / CELL))),
  down: Math.min(MASK_SIZE, Math.max(1, Math.round(height / CELL))),
});

/** The cells of the view above `level`, as ones. */
export function figureCells(logits: Float32Array, view: ViewSize, level = 0): Uint8Array {
  const { across, down } = cellsOf(view);
  const cells = new Uint8Array(MASK_SIZE * MASK_SIZE);
  for (let y = 0; y < down; y++) for (let x = 0; x < across; x++) if ((logits[y * MASK_SIZE + x] ?? 0) > level) cells[y * MASK_SIZE + x] = 1;
  return cells;
}

/** What two masks share of all that either holds, 0 to 1; two empty ones agree. */
export function overlap(a: Uint8Array, b: Uint8Array): number {
  let shared = 0;
  let either = 0;
  for (let i = 0; i < a.length; i++) {
    shared += (a[i] ?? 0) & (b[i] ?? 0);
    either += (a[i] ?? 0) | (b[i] ?? 0);
  }
  return either ? shared / either : 1;
}

/** The box around a mask's figure, in pixels of the network's picture; `null` where there is none to speak of. */
export function boxAround(cells: Uint8Array): Rect | null {
  let [x0, y0, x1, y1, count] = [MASK_SIZE, MASK_SIZE, 0, 0, 0];
  for (let y = 0; y < MASK_SIZE; y++) for (let x = 0; x < MASK_SIZE; x++) if (cells[y * MASK_SIZE + x]) {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x + 1);
    y1 = Math.max(y1, y + 1);
    count++;
  }
  return count < 4 ? null : [x0 * CELL, y0 * CELL, x1 * CELL, y1 * CELL];
}

/** Whether the figure lies at a place of the network's picture. */
export function figureAt(logits: Float32Array, x: number, y: number): boolean {
  const cell = (value: number): number => Math.min(MASK_SIZE - 1, Math.max(0, Math.floor(value / CELL)));
  return (logits[cell(y) * MASK_SIZE + cell(x)] ?? 0) > 0;
}

/** Cells of the figure along an edge of the view that are more than a stray one. */
const RUN = 4;

/** Whether the figure reaches an edge of the view where the image goes on. */
export function runsOut(logits: Float32Array, view: ViewSize, area: Rect, image: ViewSize): boolean {
  const { across, down } = cellsOf(view);
  const along = (count: number, cell: (index: number) => number): boolean => Array.from({ length: count }, (_, index) => logits[cell(index)] ?? 0).filter((logit) => logit > 0).length >= RUN;
  return (area[0] > 0 && along(down, (y) => y * MASK_SIZE)) || (area[1] > 0 && along(across, (x) => x))
    || (area[2] < image.width && along(down, (y) => y * MASK_SIZE + across - 1)) || (area[3] < image.height && along(across, (x) => (down - 1) * MASK_SIZE + x));
}
