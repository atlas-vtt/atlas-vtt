import type { Rect } from '../../geometry/rect';
import { CELL, figureCells, overlap, type ViewSize } from './gridMask';
import { MASK_SIZE } from './network/hints';
import type { Answer } from './network/maskDecoder';

/**
 * Which of the network's readings of a square is the figure framed. A reading speaks for itself by three things, and its
 * own guess of its quality is not one of them (it favours small, clean parts):
 * - others agree with it: a part or a lump of the scene is one reading's idea, the figure is what several come back to;
 * - it is sure of its outline: the figure hardly changes when a little more or less certainty is asked;
 * - it does not run along the edge of the square: what does is the ground the figure stands on.
 */
const SURE = 0.5;
const ALONG_EDGE = 0.5;

/** How wide the edge of the square is, of its side. */
const EDGE = 0.03;

export function chooseReading(answers: readonly Answer[], framed: Rect, view: ViewSize): Float32Array {
  const readings = answers.flatMap(({ readings: several, fine }) => {
    const best = Math.max(...several.map(({ quality }) => quality));
    return [...several, { logits: fine, quality: best }];
  }).map(({ logits, quality }) => ({ logits, quality, cells: figureCells(logits, view) }));
  const said = readings.reduce((sum, { quality }) => sum + quality, 0) || 1;
  const edge = edgeCells(framed);
  let chosen = readings[0];
  let most = -Infinity;
  for (const reading of readings) {
    const agreed = readings.reduce((sum, { cells, quality }) => sum + overlap(reading.cells, cells) * quality, 0) / said;
    const sure = overlap(figureCells(reading.logits, view, 1), figureCells(reading.logits, view, -1));
    const alongEdge = edge.reduce((sum, cell) => sum + (reading.cells[cell] ?? 0), 0) / (edge.length || 1);
    const worth = agreed + SURE * sure - ALONG_EDGE * alongEdge;
    if (worth <= most) continue;
    most = worth;
    chosen = reading;
  }
  if (!chosen) throw new Error('There is no reading to choose from.');
  return chosen.logits;
}

function edgeCells(framed: Rect): number[] {
  const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = framed.map((value) => Math.floor(value / CELL));
  const wide = Math.max(1, Math.floor((x1 - x0) * EDGE));
  const cells: number[] = [];
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    if (Math.min(x - x0, y - y0, x1 - 1 - x, y1 - 1 - y) < wide) cells.push(y * MASK_SIZE + x);
  }
  return cells;
}
