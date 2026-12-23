import type { Rect } from '../geometry/rect';
import { Cell, paintedCells, type Grid } from './pageToneCells';
import type { Paper } from './pageTonePockets';

/**
 * The painted masses of a page, found by their pixels rather than by the boxes of its images: a book may lay its
 * paintings into one image with the paper, and a border of plants belongs to the page's background. Inverted with the
 * text they would show as photographic negatives.
 *
 * `paintedCells` finds a mass in coarse cells; from there it is followed pixel by pixel to its edge.
 */

/** How far past its cells, in cells, a mass's edge is followed. */
const EDGE_CELLS = 4;
/** Channel distance from the paper past which a pixel belongs to the paint it touches, and where the paper's share of it ends. */
const EDGE_DIST = 46;
const FADE_FROM = 38;
const FADE_TO = 95;

function distance(src: Uint8ClampedArray, px: number, paper: Paper): number {
  return Math.max(Math.abs(src[px]! - paper.r), Math.abs(src[px + 1]! - paper.g), Math.abs(src[px + 2]! - paper.b));
}

/** Each cell's steps from a mass, up to `EDGE_CELLS`; past that 255. The mass's own cells are 0. */
function stepsFromMass(grid: Grid, cells: Uint8Array): Uint8Array {
  const { columns, rows } = grid;
  const steps = new Uint8Array(cells.length).fill(255);
  let edge: number[] = [];
  for (let at = 0; at < cells.length; at++) if (cells[at] === Cell.Mass) { steps[at] = 0; edge.push(at); }
  for (let step = 1; step <= EDGE_CELLS; step++) {
    const next: number[] = [];
    for (const at of edge) {
      const x = at % columns;
      const near = [x > 0 ? at - 1 : -1, x + 1 < columns ? at + 1 : -1, at - columns, at + columns < columns * rows ? at + columns : -1];
      for (const to of near) if (to >= 0 && steps[to] === 255) { steps[to] = step; next.push(to); }
    }
    edge = next;
  }
  return steps;
}

/**
 * Puts the page's painted masses, dimmed by `dim`, back onto its inverted pixels `out`. What lies in `pictures`, boxes in
 * pixels, is left to those who know the picture's own edge.
 */
export function preservePaintedMasses(src: Uint8ClampedArray, out: Uint8ClampedArray, width: number, height: number, scale: number, paper: Paper, dim: Uint8Array, pictures: readonly Rect[]): void {
  const painted = paintedCells(src, width, height, scale, paper);
  if (!painted) return;
  const { grid, cells } = painted;
  const { cell, columns, rows } = grid;
  const steps = stepsFromMass(grid, cells);
  const isInner = (cx: number, cy: number): boolean => {
    for (let y = Math.max(0, cy - 1); y <= Math.min(rows - 1, cy + 1); y++) {
      for (let x = Math.max(0, cx - 1); x <= Math.min(columns - 1, cx + 1); x++) if (steps[y * columns + x] !== 0) return false;
    }
    return true;
  };
  const taken = new Uint8Array(width * height);
  const queue: number[] = [];
  const take = (at: number): void => {
    if (taken[at] || distance(src, at * 4, paper) <= EDGE_DIST) return;
    taken[at] = 1;
    queue.push(at);
  };
  for (let cy = 0; cy < rows; cy++) {
    for (let cx = 0; cx < columns; cx++) {
      if (steps[cy * columns + cx] !== 0) continue;
      const inner = isInner(cx, cy);
      for (let y = cy * cell; y < Math.min(height, (cy + 1) * cell); y++) {
        for (let x = cx * cell; x < Math.min(width, (cx + 1) * cell); x++) {
          if (inner) taken[y * width + x] = 2;
          else take(y * width + x);
        }
      }
    }
  }
  const follow = (at: number, x: number, y: number): void => {
    if (steps[((y / cell) | 0) * columns + ((x / cell) | 0)] !== 255) take(at);
  };
  for (let at = queue.pop(); at !== undefined; at = queue.pop()) {
    const y = (at / width) | 0;
    const x = at - y * width;
    if (x > 0) follow(at - 1, x - 1, y);
    if (x + 1 < width) follow(at + 1, x + 1, y);
    if (y > 0) follow(at - width, x, y - 1);
    if (y + 1 < height) follow(at + width, x, y + 1);
  }
  const layCell = (cx: number, cy: number): void => {
    for (let y = cy * cell; y < Math.min(height, (cy + 1) * cell); y++) {
      const end = y * width + Math.min(width, (cx + 1) * cell);
      for (let at = y * width + cx * cell, px = at * 4; at < end; at++, px += 4) {
        if (taken[at] === 0) continue;
        const share = taken[at] === 2 ? 1 : Math.min(1, (distance(src, px, paper) - FADE_FROM) / (FADE_TO - FADE_FROM));
        for (let channel = px; channel < px + 3; channel++) out[channel] = out[channel]! * (1 - share) + dim[src[channel]!]! * share;
      }
    }
  };
  for (const [left, top, right, bottom] of pictures) {
    for (let y = Math.max(0, Math.floor(top)); y < Math.min(height, Math.ceil(bottom)); y++) taken.fill(0, y * width + Math.max(0, Math.floor(left)), y * width + Math.min(width, Math.ceil(right)));
  }
  for (let cy = 0; cy < rows; cy++) {
    for (let cx = 0; cx < columns; cx++) if (steps[cy * columns + cx] !== 255) layCell(cx, cy);
  }
}
