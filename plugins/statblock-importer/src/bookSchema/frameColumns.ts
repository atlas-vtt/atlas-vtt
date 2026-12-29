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
export const labelLike = (words: readonly Word[]): boolean => words.length <= 3 && /^\p{L}[\p{L}.&/#' -]*:?$/u.test(textOf(words));
const valueLike = (words: readonly Word[]): boolean => words.length <= 5 && /^[+\-\u2212\u2013(]?\s?(\d|[\u2014\u2013-]$)/u.test(textOf(words));

/** What comes back word for word in other statblocks: rows of names (the heads of their tables), what lines begin with before a gap (their labels), and any row of three cells or more. */
export interface Recurring { readonly heads: ReadonlySet<string>; readonly cells: ReadonlySet<string>; readonly rows: ReadonlySet<string> }

const headKey = (row: Row): string => textOf(row.words).toLowerCase();

const cellKey = (words: readonly Word[]): string => textOf(words).toLowerCase();

export function recurringIn(frames: readonly (readonly Row[])[]): Recurring {
  const least = Math.max(2, 0.3 * frames.length);
  const often = (keysOf: (rows: readonly Row[]) => string[]): Set<string> => {
    const seen = new Map<string, number>();
    for (const rows of frames) for (const key of new Set(keysOf(rows))) seen.set(key, (seen.get(key) ?? 0) + 1);
    return new Set([...seen].filter(([, count]) => count >= least).map(([key]) => key));
  };
  return {
    heads: often((rows) => rows.filter((row) => cellsOf(row, 0.5).length >= 3 && cellsOf(row, 0.5).every(labelLike)).map(headKey)),
    rows: often((rows) => rows.filter((row) => cellsOf(row, 0.5).length >= 3).map(headKey)),
    cells: often((rows) => rows.flatMap((row) => cellsOf(row).slice(0, 1)).filter((cell) => cell.length <= 5 && /\p{L}{2}/u.test(textOf(cell)) && !/\d/.test(textOf(cell))).map(cellKey)),
  };
}

/** How far a cell stands from being under a label: by the edges or the middle, whichever the column is set by. */
export function apart(label: readonly Word[], cell: readonly Word[]): number {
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
function tableAt(rows: readonly Row[], at: number, known: Recurring): TableCells[] | null {
  const [above, below, next] = [rows[at], rows[at + 1], rows[at + 2]];
  if (!above || !below || above.part !== below.part || below.y0 - above.y1 > 1.6 * (above.y1 - above.y0)) return null;
  const labels = cellsOf(above, 0.5);
  if (labels.length < 3 || !labels.every(labelLike)) return null;
  const cells = cellsOf(below, 0.5);
  if (cells.length === labels.length && cells.every(valueLike)) return labels.map((label, index) => ({ label, value: cells[index] ?? [], sure: true }));
  if (known.heads.has(headKey(above)) && labels.length >= 4 && cells.length >= 0.75 * labels.length && !(next && cellsOf(next, 0.5).length >= 0.75 * labels.length)) {
    const values = placedUnder(labels, cells);
    return labels.map((label, index) => ({ label, value: values[index] ?? [], sure: true }));
  }
  // As many cells as names, each under its own, half of them with a number: a table, though no other statblock confirms its head.
  if (labels.length >= 4 && cells.length === labels.length && cells.filter((cell) => /\d|^[\u2013\u2014-]$/.test(textOf(cell))).length >= 0.5 * cells.length && cells.every((cell, index) => apart(labels[index] ?? [], cell) < 2 * (cell[0]?.size ?? 9)) && !(next && cellsOf(next, 0.5).length >= 0.75 * labels.length)) {
    return labels.map((label, index) => ({ label, value: cells[index] ?? [], sure: true }));
  }
  const words = placedUnder(labels, below.words.map((word) => [word]));
  if (!words.every((cell) => cell.length > 0 && valueLike(cell))) return null;
  return labels.map((label, index) => ({ label, value: words[index] ?? [], sure: false }));
}

/** What stands over or under each other is one cell, on however many lines it is set. */
export function stackedCells(rows: readonly Row[], gap = GAP_EM): Word[][] {
  const columns: Word[][] = [];
  for (const cell of rows.flatMap((row) => cellsOf(row, gap))) {
    const [x0, x1] = [Math.min(...cell.map((word) => word.x0)), Math.max(...cell.map((word) => word.x1))];
    const over = columns.find((column) => Math.min(x1, ...column.map((word) => word.x1).sort((a, b) => b - a).slice(0, 1)) - Math.max(x0, Math.min(...column.map((word) => word.x0))) > 0);
    if (over) over.push(...cell);
    else columns.push([...cell]);
  }
  return columns.sort((a, b) => Math.min(...a.map((word) => word.x0)) - Math.min(...b.map((word) => word.x0)));
}

const MOST_LINES = 3;

/**
 * A head that comes back word for word in the other statblocks, on one line or several, over cells that differ from one
 * to the next: a table, whatever its names look like ("100%  75%", "Avg Hit" over "Points").
 */
function recurringTable(rows: readonly Row[], at: number, known: Recurring): { cells: TableCells[]; rows: number } | null {
  const near = (row: Row | undefined, before: Row | undefined): boolean => row !== undefined && before !== undefined && row.part === before.part && row.y0 - before.y1 < 1.2 * (row.y1 - row.y0);
  const recurs = (row: Row | undefined): boolean => row !== undefined && known.rows.has(headKey(row));
  let head = at;
  while (head < at + MOST_LINES && recurs(rows[head]) && (head === at || near(rows[head], rows[head - 1]))) head++;
  const labels = stackedCells(rows.slice(at, head), 0.5);
  if (head === at || labels.length < 3) return null;
  let end = head;
  // What wraps inside a cell is no wider than its column; anything wider is the next line of the statblock.
  const middles = labels.map((label) => ((label[0]?.x0 ?? 0) + (label.at(-1)?.x1 ?? 0)) / 2);
  const pitch = Math.max(...middles.slice(1).map((x, index) => x - (middles[index] ?? x)));
  const narrow = (row: Row): boolean => cellsOf(row, 0.5).every((cell) => (cell.at(-1)?.x1 ?? 0) - (cell[0]?.x0 ?? 0) <= pitch);
  while (end < head + MOST_LINES && near(rows[end], rows[end - 1]) && !recurs(rows[end]) && (end === head || (rows[end] as Row).y0 < (rows[end - 1] as Row).y1 - 1 || narrow(rows[end] as Row))) end++;
  const lines = rows.slice(head, end).map((row) => cellsOf(row, 0.5).length);
  // Several full lines under one head are entries of a list, each with its name.
  if (lines.length === 0 || lines.filter((count) => count >= 0.75 * labels.length).length > 1) return null;
  const values = placedUnder(labels, stackedCells(rows.slice(head, end), 0.5));
  if (values.filter((value) => value.length > 0).length < 0.75 * labels.length) return null;
  return { cells: labels.map((label, index) => ({ label, value: values[index] ?? [], sure: true })), rows: end - at };
}

/**
 * Numbers and labels in turn down a narrow column, as beside or under the badges of a card. A run that begins with a number
 * has its labels under the values, one that begins with a label has them above.
 */
function badgesAt(rows: readonly Row[], at: number): { cells: TableCells[]; rows: number } | null {
  const isNumber = (row: Row | undefined): boolean => row !== undefined && row.words.length <= 2 && /^[+\u2212\u2013-]?\d+[%+]?$/.test(textOf(row.words));
  const isName = (row: Row | undefined): boolean => row !== undefined && cellsOf(row).length === 1 && labelLike(row.words);
  const numberFirst = isNumber(rows[at]);
  const fits = (row: Row | undefined, index: number): boolean => row?.part === rows[at]?.part && ((index % 2 === 0) === numberFirst ? isNumber(row) : isName(row));
  let end = at;
  while (fits(rows[end], end - at)) end++;
  const count = Math.floor((end - at) / 2);
  // A number over the run belongs to its first label, and tells that the labels stand under their values.
  if (count < 2 || (!numberFirst && isNumber(rows[at - 1]))) return null;
  const cells = Array.from({ length: count }, (_, index): TableCells => {
    const [upper, lower] = [rows[at + 2 * index]?.words ?? [], rows[at + 2 * index + 1]?.words ?? []];
    return numberFirst ? { label: lower, value: upper, sure: true } : { label: upper, value: lower, sure: true };
  });
  return { cells, rows: 2 * count };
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

/** Three short names or more in one print, flush under each other, beside words that are flush too: labels, whether other statblocks confirm them or not. */
function namesBeside(rows: readonly (readonly [readonly Word[], readonly Word[]])[]): boolean {
  const look = (word: Word | undefined): string => (word ? `${word.face}|${word.bold}|${word.color}` : '');
  const flush = (side: 0 | 1): boolean => {
    const starts = rows.map((row) => row[side][0]?.x0 ?? 0);
    return Math.max(...starts) - Math.min(...starts) < 3;
  };
  return rows.length >= 3 && rows.every(([a]) => labelLike(a) && /^\p{Lu}/u.test(textOf(a)) && look(a[0]) === look(rows[0]?.[0][0])) && !rows.every(([, b]) => labelLike(b) && b.length === 1) && flush(0) && flush(1);
}

interface Gutter { readonly x0: number; readonly x1: number; readonly from: number; readonly to: number; readonly both: number; readonly edge: number; /** Its left side is the labels of its right. */ readonly labelled: boolean }

/** The gutter most rows leave free, with words on both sides of it in at least two of them; none where the two sides are labels and their values. */
function gutterOf(rows: readonly Row[], known: Recurring): Gutter | null {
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
      const alone = sides.filter(([a]) => a.length === 0).length;
      if ((answers >= 0.75 * paired.length && alone <= paired.length) || (closed >= 0.75 * paired.length && alone <= 2 * paired.length)) continue;
      // "Loot   2d6 crowns": the left side holds nothing but what other statblocks print there too.
      const further = paired.filter(([, b]) => cellsOf(rowOf(0, b)).length > 1).length;
      const recur = paired.filter(([a]) => known.cells.has(cellKey(a))).length >= 0.75 * paired.length;
      const labelled = paired.length >= 2 && further < 0.5 * paired.length && alone <= 2 * paired.length && (recur || namesBeside(paired));
      // A row of a table: every line has both sides, and the right one is a word or two with no label of its own.
      const beside = sides.map(([a, b]) => [cellsOf(rowOf(0, a.length > 0 ? a : b)).at(-1) ?? [], cellsOf(rowOf(0, b.length > 0 ? b : a))[0] ?? []] as const);
      if (sides.every(([a, b]) => a.length > 0 && b.length > 0) && !labelled && beside.every(([a, b]) => b.length <= 2 && !textOf([...a, ...b]).includes(':'))) continue;
      const found = { x0, x1, from, to, both, labelled, edge: Math.min(...sides.flatMap(([, b]) => b.map((word) => word.x0))) - least };
      if (!best || to - from > best.to - best.from || (to - from === best.to - best.from && x1 - x0 > best.x1 - best.x0)) best = found;
    }
  });
  return best;
}

/** A column of labels with their values beside them; a line without a label goes on with the value above it. */
function labelColumn(rows: readonly Row[], middle: number): Flow[] {
  const cells: { label: Word[]; value: Word[]; sure: boolean }[] = [];
  const loose: Row[] = [];
  for (const row of rows) {
    const [label, value] = [row.words.filter((word) => word.x0 < middle), row.words.filter((word) => word.x0 >= middle)];
    const last = cells.at(-1);
    if (label.length > 0) cells.push({ label, value, sure: true });
    else if (last) last.value.push(...value);
    else loose.push(row);
  }
  const [first] = rows;
  const before: Flow[] = loose.length > 0 ? [{ kind: 'rows', rows: loose, right: Math.max(...loose.map((row) => row.x1)) }] : [];
  return first ? [...before, { kind: 'table', cells, row: first }] : before;
}

export function flowsOf(rows: readonly Row[], known: Recurring, edge?: number): Flow[] {
  if (rows.length === 0) return [];
  const part = rows.findIndex((row) => row.part !== rows[0]?.part);
  if (part > 0) return [...flowsOf(rows.slice(0, part), known, edge), ...flowsOf(rows.slice(part), known, edge)];
  const right = edge ?? Math.max(...rows.map((row) => row.x1));
  for (let at = 0; at + 1 < rows.length; at++) {
    const table = recurringTable(rows, at, known);
    const row = rows[at];
    if (table && row) return [...flowsOf(rows.slice(0, at), known, right), { kind: 'table', cells: table.cells, row }, ...flowsOf(rows.slice(at + table.rows), known, right)];
  }
  for (let at = 0; at + 1 < rows.length; at++) {
    const cells = tableAt(rows, at, known);
    const row = rows[at];
    if (cells && row) return [...flowsOf(rows.slice(0, at), known, right), { kind: 'table', cells, row }, ...flowsOf(rows.slice(at + 2), known, right)];
  }
  for (let at = 0; at + 1 < rows.length; at++) {
    const table = gridTableAt(rows, at, cellsOf);
    const row = rows[at];
    if (table && row) return [...flowsOf(rows.slice(0, at), known, right), { kind: 'grid', table, row }, ...flowsOf(rows.slice(at + table.rows), known, right)];
  }
  for (let at = 0; at + 3 < rows.length; at++) {
    const badges = badgesAt(rows, at);
    const row = rows[at];
    if (badges && row) return [...flowsOf(rows.slice(0, at), known, right), { kind: 'table', cells: badges.cells, row }, ...flowsOf(rows.slice(at + badges.rows), known, right)];
  }
  const strip = rows.length > 1 ? rows.findIndex(isStrip) : -1;
  const line = rows[strip];
  if (line) {
    // The strip reads on with what stands over and under it, unless that is set in columns.
    const [above, below] = [flowsOf(rows.slice(0, strip), known, right), flowsOf(rows.slice(strip + 1), known, right)];
    const [over, under] = [above.length === 1 ? above[0] : undefined, below.length === 1 ? below[0] : undefined];
    const joined = [...(over?.kind === 'rows' ? over.rows : []), line, ...(under?.kind === 'rows' ? under.rows : [])];
    return [...(over?.kind === 'rows' ? [] : above), { kind: 'rows', rows: joined, right }, ...(under?.kind === 'rows' ? [] : below)];
  }
  const gutter = rows.length > 1 ? gutterOf(rows, known) : null;
  if (!gutter) return [{ kind: 'rows', rows, right }];
  const own = rows.slice(gutter.from, gutter.to + 1);
  const side = (keep: (word: Word) => boolean): Row[] => own.flatMap((row) => {
    const words = row.words.filter(keep);
    return words.length > 0 ? [rowOf(row.part, words)] : [];
  });
  const middle = (gutter.x0 + gutter.x1) / 2;
  if (gutter.labelled) return [...flowsOf(rows.slice(0, gutter.from), known, right), ...labelColumn(own, middle), ...flowsOf(rows.slice(gutter.to + 1), known, right)];
  return [
    ...flowsOf(rows.slice(0, gutter.from), known, right),
    ...flowsOf(side((word) => word.x0 < middle), known, gutter.edge),
    ...flowsOf(side((word) => word.x0 >= middle), known, right),
    ...flowsOf(rows.slice(gutter.to + 1), known, right),
  ];
}
