import type { FigureView } from './figureView';
import { boxAround, CELL, cellsOf, figureCells, overlap } from './gridMask';
import { MASK_SIZE } from './network/hints';
import { onPrint } from './printBlocks';

/**
 * Which of the network's readings of a point is the creature pointed at, not its shield nor the painting it stands in. It
 * is the largest that is not told by one of these to be something else:
 * - its outline is unsure: a lump of the scene;
 * - it fills the box around it: a panel or the whole painting. Hardly a figure of books fills more than two thirds;
 * - it runs along an edge of what was looked at: the ground, which goes on past it;
 * - it lies on print.
 * One that goes on along three edges of what was looked at is the ground and nothing else: dark paper, or a painted scene.
 * Size is weighed by its logarithm: twice as long is worth as much at any scale.
 */
const SURE = 1.5;
const FILLS = 4;
const FILLS_FROM = 0.6;
const ALONG_EDGE = 1;
const PRINT = 0.3;
/** The share of an edge the ground takes, and the edges it takes at least. */
const GROUND = 0.8;
const GROUND_EDGES = 3;

/** How much `logits` looks like the creature; `null` for a reading that holds nothing, print, or the ground. */
export function creatureWorth(logits: Float32Array, view: FigureView): number | null {
  const cells = figureCells(logits, view);
  const box = boxAround(cells);
  if (!box) return null;
  const { across, down } = cellsOf(view);
  let [count, printed] = [0, 0];
  const along = [0, 0, 0, 0];
  for (let y = 0; y < down; y++) for (let x = 0; x < across; x++) {
    if (!cells[y * MASK_SIZE + x]) continue;
    count++;
    if (view.print.length > 0 && onPrint(view.print, (x + 0.5) * CELL, (y + 0.5) * CELL)) printed++;
    [x === 0, y === 0, x === across - 1, y === down - 1].forEach((at, side) => { if (at) along[side] = (along[side] ?? 0) + 1; });
  }
  if (printed > count * PRINT) return null;
  const filled = (count * CELL * CELL) / ((box[2] - box[0]) * (box[3] - box[1]));
  const edges = [(along[0] ?? 0) / down, (along[1] ?? 0) / across, (along[2] ?? 0) / down, (along[3] ?? 0) / across];
  if (edges.filter((share) => share >= GROUND).length >= GROUND_EDGES) return null;
  const sure = overlap(figureCells(logits, view, 1), figureCells(logits, view, -1));
  return Math.log(Math.sqrt(count / (across * down))) + SURE * sure - FILLS * Math.max(0, filled - FILLS_FROM) - ALONG_EDGE * Math.max(...edges);
}
