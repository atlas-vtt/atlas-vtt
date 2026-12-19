/**
 * The one assignment solver of the importer: the Hungarian method (Kuhn–Munkres,
 * shortest augmenting paths with potentials, O(n²m)) over a cost matrix, and a
 * helper that adds a "no assignment" choice to every row, so a label may stay
 * without a field and a picture without a record when every pairing costs more.
 */

/** Row `i` is paired with column `columns[i]`, or -1 where it has none. */
export interface Assignment {
  readonly columns: readonly number[];
  readonly cost: number;
}

type Matrix = readonly (readonly number[])[];

function cell(costs: Matrix, row: number, col: number): number {
  return costs[row]?.[col] ?? 0;
}

/**
 * Solves the minimum-cost assignment of rows to columns. With more rows than
 * columns some rows get none (-1); with more columns than rows some columns stay
 * free. Costs must be finite; use a large finite cost for a forbidden pair.
 */
export function solveAssignment(costs: Matrix): Assignment {
  const rows = costs.length;
  if (rows === 0) return { columns: [], cost: 0 };
  const cols = costs[0]?.length ?? 0;
  if (cols === 0) return { columns: costs.map(() => -1), cost: 0 };
  if (rows > cols) {
    const flipped = solveAssignment(transpose(costs, cols));
    const columns = new Array<number>(rows).fill(-1);
    flipped.columns.forEach((row, col) => {
      if (row >= 0) columns[row] = col;
    });
    return { columns, cost: flipped.cost };
  }
  return solveWide(costs, rows, cols);
}

/**
 * Solves an assignment where every row may also take "no column" at
 * `noneCost(row)`. A row is paired only where that is cheaper than leaving it
 * and every other row as they would otherwise be.
 */
export function solveWithNone(costs: Matrix, noneCost: (row: number) => number): Assignment {
  const rows = costs.length;
  if (rows === 0) return { columns: [], cost: 0 };
  const cols = costs[0]?.length ?? 0;
  // One private "none" column per row; other rows may not take it.
  const blocked = forbiddenCost(costs, noneCost);
  const padded = costs.map((row, i) => {
    const nones = new Array<number>(rows).fill(blocked);
    nones[i] = noneCost(i);
    return [...row, ...nones];
  });
  const solved = solveAssignment(padded);
  const columns = solved.columns.map((col) => (col >= cols ? -1 : col));
  return { columns, cost: solved.cost };
}

/** A cost no optimal assignment takes while any allowed one exists. */
function forbiddenCost(costs: Matrix, noneCost: (row: number) => number): number {
  let total = 1;
  costs.forEach((row, i) => {
    total += Math.abs(noneCost(i));
    for (const value of row) total += Math.abs(value);
  });
  return total;
}

function transpose(costs: Matrix, cols: number): number[][] {
  const out: number[][] = [];
  for (let j = 0; j < cols; j++) out.push(costs.map((row) => row[j] ?? 0));
  return out;
}

/** Reads a typed array where every index is in range by construction. */
function at(array: Float64Array | Int32Array, index: number): number {
  return array[index] ?? 0;
}

/** rows ≤ cols. Classic potentials formulation, 1-based internally. */
function solveWide(costs: Matrix, rows: number, cols: number): Assignment {
  const u = new Float64Array(rows + 1);
  const v = new Float64Array(cols + 1);
  // p[j]: the row (1-based) paired with column j, 0 where it is free.
  const p = new Int32Array(cols + 1);
  const way = new Int32Array(cols + 1);
  for (let i = 1; i <= rows; i++) {
    p[0] = i;
    let j0 = 0;
    const minv = new Float64Array(cols + 1).fill(Infinity);
    const used = new Uint8Array(cols + 1);
    do {
      used[j0] = 1;
      const i0 = at(p, j0);
      let delta = Infinity;
      let j1 = 0;
      for (let j = 1; j <= cols; j++) {
        if (used[j]) continue;
        const cur = cell(costs, i0 - 1, j - 1) - at(u, i0) - at(v, j);
        if (cur < at(minv, j)) {
          minv[j] = cur;
          way[j] = j0;
        }
        if (at(minv, j) < delta) {
          delta = at(minv, j);
          j1 = j;
        }
      }
      for (let j = 0; j <= cols; j++) {
        if (used[j]) {
          const row = at(p, j);
          u[row] = at(u, row) + delta;
          v[j] = at(v, j) - delta;
        } else {
          minv[j] = at(minv, j) - delta;
        }
      }
      j0 = j1;
    } while (at(p, j0) !== 0);
    do {
      const j1 = at(way, j0);
      p[j0] = at(p, j1);
      j0 = j1;
    } while (j0 !== 0);
  }
  const columns = new Array<number>(rows).fill(-1);
  let cost = 0;
  for (let j = 1; j <= cols; j++) {
    const row = at(p, j);
    if (row !== 0) {
      columns[row - 1] = j - 1;
      cost += cell(costs, row - 1, j - 1);
    }
  }
  return { columns, cost };
}
