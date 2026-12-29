import { gridTableAt, type GridTable } from './frameTables';
import { rowOf, type Row, type Word } from './frameWords';

/**
 * The frame's rows in the order they are read: a gutter that several rows leave free cuts them into
 * columns read one after the other, a row of labels over a row of values is a table of its own.
 */

export interface TableCells {
  readonly label: readonly Word[];
  readonly value: readonly Word[];
  /** The row holds as many values as labels, one under each; else each word went to the nearest label. */
  readonly sure: boolean;
}

export type Flow = { readonly kind: 'rows'; readonly rows: readonly Row[]; /** How far to the right its lines could run. */ readonly right: number } | { readonly kind: 'table'; readonly cells: readonly TableCells[]; readonly row: Row } | { readonly kind: 'grid'; readonly table: GridTable; readonly row: Row };

const GAP_EM = 0.9;
/** A gap of this width stands alone; a narrower one needs a second row that leaves it free. */
const WIDE_EM = 2.2;

const em = (word: Word | undefined, other: Word | undefined): number => Math.min(word?.size ?? 9, other?.size ?? 9);

/** The row cut at its gaps. */
export function cellsOf(row: Row, gap = GAP_EM): Word[][] {
  const cells: Word[][] = [];
  for (const word of row.words) {
    const cell = cells.at(-1);
    const last = cell?.at(-1);
    if (cell && last && word.x0 - last.x1 <= gap * em(last, word)) cell.push(word);
    else cells.push([word]);
  }
  return cells;
}

const textOf = (words: readonly Word[]): string => words.map((word) => word.text).join(' ');
const labelLike = (words: readonly Word[]): boolean => words.length <= 3 && /^\p{L}[\p{L}.&/#' -]*:?$/u.test(textOf(words));
const valueLike = (words: readonly Word[]): boolean => words.length <= 5 && /^[+\-\u2212\u2013(]?\s?(\d|[\u2014\u2013-]$)/u.test(textOf(words));

/** Rows of names that come back word for word in other statblocks: the heads of their tables. */
export type TableHeads = ReadonlySet<string>;

const headKey = (row: Row): string => textOf(row.words).toLowerCase();

export function tableHeads(frames: readonly (readonly Row[])[]): TableHeads {
  const seen = new Map<string, number>();
  for (const rows of frames) for (const key of new Set(rows.filter((row) => cellsOf(row, 0.5).length >= 3 && cellsOf(row, 0.5).every(labelLike)).map(headKey))) seen.set(key, (seen.get(key) ?? 0) + 1);
  return new Set([...seen].filter(([, count]) => count >= Math.max(2, 0.3 * frames.length)).map(([key]) => key));
}

/** How far a cell stands from being under a label: by the edges or the middle, whichever the column is set by. */
function apart(label: readonly Word[], cell: readonly Word[]): number {
  const [a0, a1, b0, b1] = [label[0]?.x0 ?? 0, label.at(-1)?.x1 ?? 0, cell[0]?.x0 ?? 0, cell.at(-1)?.x1 ?? 0];
  return Math.min(Math.abs(a0 - b0), Math.abs(a1 - b1), Math.abs(a0 + a1 - b0 - b1) / 2);
}

/** The cells under each label they stand nearest to. */
function placedUnder(labels: readonly (readonly Word[])[], cells: readonly (readonly Word[])[]): Word[][] {
  const placed = labels.map((): Word[] => []);
  for (const cell of cells) {
    const nearest = labels.reduce((best, label, index) => (apart(label, cell) < apart(labels[best] ?? [], cell) ? index : best), 0);
    placed[nearest]?.push(...cell);
  }
  return placed;
}

/** Labels in one row with their values under them, cell under cell. Under a head other statblocks print as well, a value may be anything. */
function tableAt(rows: readonly Row[], at: number, heads: TableHeads): TableCells[] | null {
  const [above, below, next] = [rows[at], rows[at + 1], rows[at + 2]];
  if (!above || !below || above.part !== below.part || below.y0 - above.y1 > 1.6 * (above.y1 - above.y0)) return null;
  const labels = cellsOf(above, 0.5);
  if (labels.length < 3 || !labels.every(labelLike)) return null;
  const cells = cellsOf(below, 0.5);
  if (cells.length === labels.length && cells.every(valueLike)) return labels.map((label, index) => ({ label, value: cells[index] ?? [], sure: true }));
  if (heads.has(headKey(above)) && labels.length >= 4 && cells.length >= 0.75 * labels.length && !(next && cellsOf(next, 0.5).length >= 0.75 * labels.length)) {
    const values = placedUnder(labels, cells);
    return labels.map((label, index) => ({ label, value: values[index] ?? [], sure: true }));
  }
  const words = placedUnder(labels, below.words.map((word) => [word]));
  if (!words.every((cell) => cell.length > 0 && valueLike(cell))) return null;
  return labels.map((label, index) => ({ label, value: words[index] ?? [], sure: false }));
}

/** A strip of labels each with its value beside it ("INT 6  REF 8  DEX 8"): read along the row, whatever columns stand over it. */
export function isStrip(row: Pick<Row, 'words'>): boolean {
  let pairs = 0;
  let label: Word[] = [];
  for (const word of row.words) {
    if (/^[+\-\u2212\u2013]?\d+$/.test(word.text)) {
      if (label.length === 0 || !labelLike(label)) return false;
      pairs++;
      label = [];
    } else label.push(word);
  }
  return pairs >= 3 && label.length === 0;
}

interface Gutter { readonly x0: number; readonly x1: number; readonly from: number; readonly to: number; readonly both: number; readonly edge: number }

/** The gutter most rows leave free, with words on both sides of it in at least two of them; none where the two sides are labels and their values. */
function gutterOf(rows: readonly Row[]): Gutter | null {
  let best: Gutter | null = null;
  rows.forEach((row, at) => {
    const cells = cellsOf(row);
    for (let index = 0; index + 1 < cells.length; index++) {
      const left = cells[index]?.at(-1);
      const right = cells[index + 1]?.[0];
      if (!left || !right) continue;
      let [x0, x1] = [left.x1, right.x0];
      const least = GAP_EM * em(left, right);
      let [from, to, both, wrapped] = [at, at, 1, 0];
      let last = at;
      const grow = (row: Row | undefined): boolean => {
        if (!row || row.part !== rows[at]?.part) return false;
        // The widest space between two words that lies in the gutter so far; a margin of the row only where none does.
        let [leftEnd, rightStart, widest] = [-Infinity, -Infinity, -Infinity];
        [undefined, ...row.words].forEach((word, index) => {
          const [a, b] = [word?.x1 ?? -Infinity, row.words[index]?.x0 ?? Infinity];
          const own = Math.min(b, x1) - Math.max(a, x0);
          const free = word === undefined || index === row.words.length ? (own >= 0.85 * least ? 0.85 * least : own) : own;
          if (free > widest) [leftEnd, rightStart, widest] = [a, b, free];
        });
        const [a, b] = [Math.max(x0, leftEnd), Math.min(x1, rightStart)];
        if (b - a < 0.85 * least) return false;
        [x0, x1] = [a, b];
        if (leftEnd > -Infinity && rightStart < Infinity) {
          both++;
          last = Math.max(last, rows.indexOf(row));
        }
        else wrapped++;
        return true;
      };
      while (grow(rows[to + 1])) to++;
      while (grow(rows[from - 1])) from--;
      // Lines on the left alone, over a line that runs across, belong to what follows both columns.
      const lastRight = rows.slice(0, to + 1).findLastIndex((each) => each.words.some((word) => word.x0 >= x1 - 1));
      if (rows[to + 1] && rows[to + 1]?.part === row.part) to = Math.max(last, lastRight);
      while (from < at && rows[from - 1] && (rows[from]?.x1 ?? 0) <= x0 + 1) from++;
      const own = rows.slice(from, to + 1);
      const wide = x1 - x0 >= WIDE_EM * em(left, right);
      if (both < 2 && !(wide && wrapped > 0)) continue;
      const sides = own.map((each) => [each.words.filter((word) => word.x0 < x0 + 1), each.words.filter((word) => word.x0 >= x1 - 1)] as const);
      const paired = sides.filter(([a, b]) => a.length > 0 && b.length > 0);
      // "AC   18" over "PD   16": the right side answers the left, row by row.
      const answers = paired.filter(([a, b]) => {
        const label = cellsOf(rowOf(0, a)).at(-1) ?? [];
        const [name, value] = [label.at(-1), cellsOf(rowOf(0, b))[0]?.[0]];
        const colon = name?.text.endsWith(':') === true && (value?.bold !== name.bold || value.color !== name.color || value.face !== name.face || valueLike(b));
        return colon || (valueLike(b) && b.length <= 2 && label.length <= 8 && !/\d/.test(textOf(label).replace(/\([^)]*\)/g, '')));
      }).length;
      // "Move:   15 feet": labels that close with a colon are answered by whatever stands beside them.
      const closed = paired.filter(([a]) => a.at(-1)?.text.endsWith(':') === true).length;
      if (Math.max(answers, closed) >= 0.75 * paired.length && sides.filter(([a]) => a.length === 0).length <= paired.length) continue;
      // A row of a table: every line has both sides, and the right one is a word or two with no label of its own.
      const beside = sides.map(([a, b]) => [cellsOf(rowOf(0, a.length > 0 ? a : b)).at(-1) ?? [], cellsOf(rowOf(0, b.length > 0 ? b : a))[0] ?? []] as const);
      if (sides.every(([a, b]) => a.length > 0 && b.length > 0) && beside.every(([a, b]) => b.length <= 2 && !textOf([...a, ...b]).includes(':'))) continue;
      const found = { x0, x1, from, to, both, edge: Math.min(...sides.flatMap(([, b]) => b.map((word) => word.x0))) - least };
      if (!best || to - from > best.to - best.from || (to - from === best.to - best.from && x1 - x0 > best.x1 - best.x0)) best = found;
    }
  });
  return best;
}

export function flowsOf(rows: readonly Row[], heads: TableHeads, edge?: number): Flow[] {
  if (rows.length === 0) return [];
  const part = rows.findIndex((row) => row.part !== rows[0]?.part);
  if (part > 0) return [...flowsOf(rows.slice(0, part), heads, edge), ...flowsOf(rows.slice(part), heads, edge)];
  const right = edge ?? Math.max(...rows.map((row) => row.x1));
  for (let at = 0; at + 1 < rows.length; at++) {
    const cells = tableAt(rows, at, heads);
    const row = rows[at];
    if (cells && row) return [...flowsOf(rows.slice(0, at), heads, right), { kind: 'table', cells, row }, ...flowsOf(rows.slice(at + 2), heads, right)];
  }
  for (let at = 0; at + 1 < rows.length; at++) {
    const table = gridTableAt(rows, at, cellsOf);
    const row = rows[at];
    if (table && row) return [...flowsOf(rows.slice(0, at), heads, right), { kind: 'grid', table, row }, ...flowsOf(rows.slice(at + table.rows), heads, right)];
  }
  const strip = rows.length > 1 ? rows.findIndex(isStrip) : -1;
  const line = rows[strip];
  if (line) {
    // The strip reads on with what stands over and under it, unless that is set in columns.
    const [above, below] = [flowsOf(rows.slice(0, strip), heads, right), flowsOf(rows.slice(strip + 1), heads, right)];
    const [over, under] = [above.length === 1 ? above[0] : undefined, below.length === 1 ? below[0] : undefined];
    const joined = [...(over?.kind === 'rows' ? over.rows : []), line, ...(under?.kind === 'rows' ? under.rows : [])];
    return [...(over?.kind === 'rows' ? [] : above), { kind: 'rows', rows: joined, right }, ...(under?.kind === 'rows' ? [] : below)];
  }
  const gutter = rows.length > 1 ? gutterOf(rows) : null;
  if (!gutter) return [{ kind: 'rows', rows, right }];
  const own = rows.slice(gutter.from, gutter.to + 1);
  const side = (keep: (word: Word) => boolean): Row[] => own.flatMap((row) => {
    const words = row.words.filter(keep);
    return words.length > 0 ? [rowOf(row.part, words)] : [];
  });
  const middle = (gutter.x0 + gutter.x1) / 2;
  return [
    ...flowsOf(rows.slice(0, gutter.from), heads, right),
    ...flowsOf(side((word) => word.x0 < middle), heads, gutter.edge),
    ...flowsOf(side((word) => word.x0 >= middle), heads, right),
    ...flowsOf(rows.slice(gutter.to + 1), heads, right),
  ];
}
