import type { Rect } from '../../geometry/rect';
import { CELL } from './gridMask';
import { MASK_SIZE, type HintPoint } from './network/hints';

/**
 * What the user says of a mask: a point or a short stroke that belongs to the figure, or that does not. What holds for a
 * mark, whatever the network makes of it: where it was made it wins, for good or until a later mark crosses it; and "this
 * too" only ever adds, "not this" only ever takes away, so a mark at one end cannot spoil the other.
 */
export interface FigureMark {
  readonly figure: boolean;
  /** One point, or the stroke's points in order, in the image's pixels. */
  readonly points: readonly (readonly [x: number, y: number])[];
}

/** A mark in the pixels of the network's picture. */
export interface PlacedMark {
  readonly figure: boolean;
  readonly points: readonly (readonly [x: number, y: number])[];
}

/** Places of a stroke the network is told of: enough to say how far it goes. */
const TOLD = 3;
/** Cells around a mark that are held to it. */
const HELD = 2;
/** The logit of what is held: nearly certain. */
const CERTAIN = 4;
/** A box around the figure takes a mark in with this much around it, in pixels of the network's picture. */
const AROUND = 16;

export function hintPoints({ figure, points }: PlacedMark): HintPoint[] {
  const picked = points.length <= TOLD ? points : Array.from({ length: TOLD }, (_, index) => points[Math.round((index * (points.length - 1)) / (TOLD - 1))]);
  return picked.flatMap((point) => (point ? [{ x: point[0], y: point[1], figure }] : []));
}

/** The box around the figure so far, with a mark that belongs to it. */
export function boxWithMark(box: Rect, { figure, points }: PlacedMark): Rect {
  if (!figure) return box;
  return points.reduce<Rect>(([x0, y0, x1, y1], [x, y]) => [Math.min(x0, x - AROUND), Math.min(y0, y - AROUND), Math.max(x1, x + AROUND), Math.max(y1, y + AROUND)], box);
}

/** `found` as the marks allow it: no other way than the last of them says from `before`, and as each says where it was made. */
export function heldToMarks(found: Float32Array, before: Float32Array, marks: readonly PlacedMark[]): Float32Array {
  const last = marks[marks.length - 1];
  if (!last) return found;
  const held = found.map((logit, cell) => (last.figure ? Math.max(logit, before[cell] ?? 0) : Math.min(logit, before[cell] ?? 0)));
  for (const mark of marks) for (const cell of cellsAlong(mark)) held[cell] = mark.figure ? Math.max(held[cell] ?? 0, CERTAIN) : Math.min(held[cell] ?? 0, -CERTAIN);
  return held;
}

function cellsAlong({ points }: PlacedMark): Set<number> {
  const cells = new Set<number>();
  points.forEach(([x, y], index) => {
    const [fromX, fromY] = points[index - 1] ?? [x, y];
    const steps = Math.max(1, Math.ceil(Math.hypot(x - fromX, y - fromY) / CELL));
    for (let step = 1; step <= steps; step++) {
      const across = Math.floor((fromX + ((x - fromX) * step) / steps) / CELL);
      const down = Math.floor((fromY + ((y - fromY) * step) / steps) / CELL);
      for (let dy = -HELD; dy <= HELD; dy++) for (let dx = -HELD; dx <= HELD; dx++) {
        if (dx * dx + dy * dy > HELD * HELD) continue;
        const [column, row] = [across + dx, down + dy];
        if (column >= 0 && row >= 0 && column < MASK_SIZE && row < MASK_SIZE) cells.add(row * MASK_SIZE + column);
      }
    }
  });
  return cells;
}
