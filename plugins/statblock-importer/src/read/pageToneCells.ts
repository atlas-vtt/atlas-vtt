import type { Paper } from './pageTonePockets';

/**
 * Where a page is painted, told from small cells of it. Text covers little of a cell and paint nearly all, so cells mostly
 * painted and joined into a mass larger than any heading are art; the pale parts a painting surrounds are its own too.
 */

/** A cell's side in points: about the height of a small letter. */
const CELL_PT = 6;
/** Pixels read across a cell. */
const SAMPLES = 4;
/** Paint is dark or vivid; a pale panel behind text inverts with it. */
const PAINT_LUM = 150;
const PAINT_CHROMA = 90;
/** The share of a cell that paint covers. */
const DENSE = 0.6;
/** The least mass, in square points, and the share of it with paint `CORE_CELLS` deep on every side: a title's strokes and
 * a bar behind a label are nowhere that thick, however long, and invert whole with their text. */
const MASS_PT2 = 900;
const CORE_CELLS = 2;
const CORE_SHARE = 0.04;
/** A mass has colour in this share of it; a black drawing inverts with the page. */
const COLOUR_CHROMA = 24;
const COLOUR_SHARE = 0.2;
/** A black bar or panel, unlike a drawing, fills this share of the box around it, or runs across half the page. */
const SOLID_SHARE = 0.85;
/** A cell is a pale part of a painting where masses lie on its sides within this many points and it is off the paper's
 * colour: on three sides most of the cell past the paper's grain, on all four sides past its bare colour. */
const BAY_PT = 60;
const GRAIN_DIST = 24;
const BARE_DIST = 12;
const PALE_SHARE = 0.6;
const BAY_ROUNDS = 4;
/** Masses over this share of a box's rim frame it: all in it is the picture. */
const FRAME_SHARE = 0.85;
/** The largest hole, in square points, that is the painting's unless most of it is bare paper. */
const HOLE_PT2 = 2500;
const BARE_SHARE = 0.8;

/** The cells a page is read in. */
export interface Grid {
  readonly cell: number;
  readonly columns: number;
  readonly rows: number;
}

/** A cell of paper or text, one paint covers, and one of a painted mass. */
export const enum Cell { Bare, Dense, Mass }

/** What each cell holds, in pixels: those of paint, with colour, off the paper past its grain, and off its bare colour. */
interface CellCounts {
  readonly painted: Uint32Array;
  readonly coloured: Uint32Array;
  readonly covered: Uint32Array;
  readonly tinted: Uint32Array;
}

/** Counts each cell's pixels from about `SAMPLES` across and as many down, each standing for those around it. */
function countCells(src: Uint8ClampedArray, width: number, height: number, grid: Grid, paper: Paper): CellCounts {
  const { cell, columns, rows } = grid;
  const count = (): Uint32Array => new Uint32Array(columns * rows);
  const counts: CellCounts = { painted: count(), coloured: count(), covered: count(), tinted: count() };
  const { painted, coloured, covered, tinted } = counts;
  const step = Math.max(1, Math.floor(cell / SAMPLES));
  const weight = step * step;
  const [pr, pg, pb] = [Math.round(paper.r), Math.round(paper.g), Math.round(paper.b)];
  for (let y = 0; y < height; y += step) {
    const row = ((y / cell) | 0) * columns;
    let px = y * width * 4;
    for (let x = 0; x < width; x += step, px += 4 * step) {
      const r = src[px]!;
      const g = src[px + 1]!;
      const b = src[px + 2]!;
      const dr = r > pr ? r - pr : pr - r;
      const dg = g > pg ? g - pg : pg - g;
      const db = b > pb ? b - pb : pb - b;
      const off = dr > dg ? (dr > db ? dr : db) : (dg > db ? dg : db);
      if (off <= BARE_DIST) continue;
      const at = row + ((x / cell) | 0);
      tinted[at]! += weight;
      if (off <= GRAIN_DIST) continue;
      covered[at]! += weight;
      const max = r > g ? (r > b ? r : b) : (g > b ? g : b);
      const min = r < g ? (r < b ? r : b) : (g < b ? g : b);
      if (max - min > COLOUR_CHROMA) coloured[at]! += weight;
      if (max - min > PAINT_CHROMA || 54 * r + 183 * g + 18 * b < 255 * PAINT_LUM) painted[at]! += weight;
    }
  }
  return counts;
}

/** The cells paint nearly covers. */
function denseCells(width: number, height: number, grid: Grid, painted: Uint32Array): Uint8Array {
  const { cell, columns, rows } = grid;
  const cells = new Uint8Array(columns * rows);
  for (let at = 0; at < cells.length; at++) {
    const x = at % columns;
    const y = (at - x) / columns;
    const size = (Math.min(width, (x + 1) * cell) - x * cell) * (Math.min(height, (y + 1) * cell) - y * cell);
    if (painted[at]! >= DENSE * size) cells[at] = Cell.Dense;
  }
  return cells;
}

/** The groups of the cells `member` names that touch, at their corners too. */
function groupsOf(grid: Grid, member: (at: number) => boolean): number[][] {
  const { columns, rows } = grid;
  const seen = new Uint8Array(columns * rows);
  const groups: number[][] = [];
  for (let start = 0; start < seen.length; start++) {
    if (seen[start] || !member(start)) continue;
    seen[start] = 1;
    const group = [start];
    for (let head = 0; head < group.length; head++) {
      const at = group[head]!;
      const x = at % columns;
      const y = (at - x) / columns;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (x + dx < 0 || x + dx >= columns || y + dy < 0 || y + dy >= rows) continue;
          const next = at + dy * columns + dx;
          if (seen[next] || !member(next)) continue;
          seen[next] = 1;
          group.push(next);
        }
      }
    }
    groups.push(group);
  }
  return groups;
}

interface CellBox {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

function boxOf(grid: Grid, group: readonly number[]): CellBox {
  let [left, right, top, bottom] = [grid.columns, 0, grid.rows, 0];
  for (const at of group) {
    const x = at % grid.columns;
    const y = (at - x) / grid.columns;
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  }
  return { left, right, top, bottom };
}

/** Whether `group` is a bar or a panel: its cells fill the box around them, or most lie in runs across half the page. */
function isSolid(grid: Grid, group: readonly number[]): boolean {
  const { left, right, top, bottom } = boxOf(grid, group);
  if (group.length >= SOLID_SHARE * (right - left + 1) * (bottom - top + 1)) return true;
  const inRow = new Map<number, number>();
  for (const at of group) inRow.set((at / grid.columns) | 0, (inRow.get((at / grid.columns) | 0) ?? 0) + 1);
  let across = 0;
  for (const cells of inRow.values()) if (cells >= grid.columns / 2) across += cells;
  return across >= group.length / 2;
}

/** Whether `group` is thick, as paint is and lettering is not: enough of its cells have paint on all sides. */
function isThick(grid: Grid, cells: Uint8Array, group: readonly number[]): boolean {
  const { columns, rows } = grid;
  let inner = 0;
  for (const at of group) {
    const x = at % columns;
    const y = (at - x) / columns;
    let whole = true;
    for (let dy = -CORE_CELLS; dy <= CORE_CELLS && whole; dy++) {
      for (let dx = -CORE_CELLS; dx <= CORE_CELLS && whole; dx++) {
        // Past the page's edge the paint goes on: a border bleeds off the sheet.
        if (x + dx >= 0 && x + dx < columns && y + dy >= 0 && y + dy < rows) whole = cells[at + dy * columns + dx] === Cell.Dense;
      }
    }
    if (whole) inner++;
  }
  return inner >= CORE_SHARE * group.length;
}

/** Marks the masses among `cells`; whether there is any. */
function markMasses(grid: Grid, cells: Uint8Array, coloured: Uint32Array, cellPt2: number): boolean {
  const pixels = grid.cell * grid.cell;
  let any = false;
  const thick = groupsOf(grid, (at) => cells[at] === Cell.Dense).filter((group) => group.length * cellPt2 >= MASS_PT2 && isThick(grid, cells, group));
  for (const group of thick) {
    const colour = group.reduce((all, at) => all + coloured[at]!, 0);
    if (colour < COLOUR_SHARE * group.length * pixels && !isSolid(grid, group)) continue;
    any = true;
    for (const at of group) cells[at] = Cell.Mass;
  }
  return any;
}

/** Marks the pale cells that masses surround on at least three sides: a ghost's body, a glow, a bright sky's bay. */
function fillBays(grid: Grid, cells: Uint8Array, covered: Uint32Array, tinted: Uint32Array, reach: number): void {
  const { cell, columns, rows } = grid;
  const pale = PALE_SHARE * cell * cell;
  for (let round = 0; round < BAY_ROUNDS; round++) {
    const sides = new Uint8Array(cells.length);
    const sweep = (start: number, step: number, length: number): void => {
      let since = reach + 1;
      for (let i = 0, at = start; i < length; i++, at += step) {
        since = cells[at] === Cell.Mass ? 0 : since + 1;
        if (since <= reach) sides[at]!++;
      }
    };
    for (let y = 0; y < rows; y++) {
      sweep(y * columns, 1, columns);
      sweep((y + 1) * columns - 1, -1, columns);
    }
    for (let x = 0; x < columns; x++) {
      sweep(x, columns, rows);
      sweep((rows - 1) * columns + x, -columns, rows);
    }
    let filled = 0;
    for (let at = 0; at < cells.length; at++) {
      if (cells[at] === Cell.Mass || sides[at]! < 3 || (sides[at] === 4 ? tinted : covered)[at]! < pale) continue;
      cells[at] = Cell.Mass;
      filled++;
    }
    if (filled === 0) return;
  }
}

/** Whether the masses frame the box around `group`. */
function frames(grid: Grid, cells: Uint8Array, box: CellBox): boolean {
  let rim = 0;
  let held = 0;
  const count = (x: number, y: number): void => {
    rim++;
    if (cells[y * grid.columns + x] === Cell.Mass) held++;
  };
  for (let x = box.left; x <= box.right; x++) { count(x, box.top); count(x, box.bottom); }
  for (let y = box.top + 1; y < box.bottom; y++) { count(box.left, y); count(box.right, y); }
  return held >= FRAME_SHARE * rim;
}

/** Marks what lies in a framed picture, and the small holes of the others that are not bare paper. */
function fillPictures(grid: Grid, cells: Uint8Array, tinted: Uint32Array, cellPt2: number): void {
  const { cell, columns, rows } = grid;
  for (const group of groupsOf(grid, (at) => cells[at] === Cell.Mass)) {
    const box = boxOf(grid, group);
    if (!frames(grid, cells, box) || (box.right - box.left + 1) * (box.bottom - box.top + 1) > FRAME_SHARE * columns * rows) continue;
    for (let y = box.top; y <= box.bottom; y++) cells.fill(Cell.Mass, y * columns + box.left, y * columns + box.right + 1);
  }
  for (const hole of groupsOf(grid, (at) => cells[at] !== Cell.Mass)) {
    if (hole.length * cellPt2 > HOLE_PT2) continue;
    const off = hole.reduce((all, at) => all + tinted[at]!, 0);
    if (off < (1 - BARE_SHARE) * hole.length * cell * cell) continue;
    for (const at of hole) cells[at] = Cell.Mass;
  }
}

/** The page's cells with its painted masses marked, `scale` pixels to the point; `null` where it has none. */
export function paintedCells(src: Uint8ClampedArray, width: number, height: number, scale: number, paper: Paper): { readonly grid: Grid; readonly cells: Uint8Array } | null {
  const cell = Math.max(3, Math.round(CELL_PT * scale));
  const grid: Grid = { cell, columns: Math.ceil(width / cell), rows: Math.ceil(height / cell) };
  const { painted, coloured, covered, tinted } = countCells(src, width, height, grid, paper);
  const cells = denseCells(width, height, grid, painted);
  const cellPt2 = (cell / scale) ** 2;
  if (!markMasses(grid, cells, coloured, cellPt2)) return null;
  fillBays(grid, cells, covered, tinted, Math.max(1, Math.round((BAY_PT * scale) / cell)));
  fillPictures(grid, cells, tinted, cellPt2);
  return { grid, cells };
}
