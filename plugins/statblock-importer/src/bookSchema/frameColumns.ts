import { numberedListIn } from './numberedLists';
import { readsAcross } from './tornLines';
import { columnTableIn, headedTableIn, type CellTable } from './cellTables';
import { valueTableIn } from './valueTables';
import { groupStripsIn } from './groupStrips';
import { gridTableAt, type GridTable } from './frameTables';
import { rowOf, type Row, type Word } from './frameWords';
import { gutterOf, type Gutter } from './gutters';
import { narrowGutterIn } from './narrowGutters';
import { badgeTable, namedTable, recurringTable, strippedTable, withBonuses, type HeadedTable, type TableCells } from './headedTables';
import { cellsOf, labelLike, type Recurring } from './rowCells';

/**
 * The frame's rows in the order they are read: tables are cut out as tables, and a gutter that several rows leave free
 * cuts the rest into columns read one after the other.
 */

interface RowsFlow { readonly kind: 'rows'; readonly rows: readonly Row[]; /** How far to the right its lines could run. */ readonly right: number; /** Read across because the cut into columns tore it, or there may be none: nothing in it is sure. */ readonly unsure?: boolean }
interface TableFlow { readonly kind: 'table'; readonly cells: readonly TableCells[]; readonly row: Row }
interface GridFlow { readonly kind: 'grid'; readonly table: GridTable; readonly row: Row }
export type Flow = RowsFlow | TableFlow | GridFlow;

interface Pair { readonly label: Word[]; readonly value: Word[] }

/** A strip of labels each with its value beside it ("INT 6  REF 8  DEX -"): read along the row, whatever columns stand over it. */
function stripPairs(row: Pick<Row, 'words'>): Pair[] | null {
  const pairs: Pair[] = [];
  let label: Word[] = [];
  for (const word of row.words) {
    if (/^[+\-\u2212\u2013]?\d+$|^[\u2014\u2013-]$/.test(word.text)) {
      if (label.length === 0 || !labelLike(label)) return null;
      pairs.push({ label, value: [word] });
      label = [];
    } else label.push(word);
  }
  return pairs.length >= 3 && label.length === 0 && pairs.some(({ value }) => /\d/.test(value[0]?.text ?? '')) ? pairs : null;
}

export const isStrip = (row: Pick<Row, 'words'>): boolean => stripPairs(row) !== null;

interface Found { readonly at: number; readonly rows: number; readonly flow: TableFlow | GridFlow }

/** The first table of the rows, by the surest of its signs. */
function tableIn(rows: readonly Row[], known: Recurring): Found | null {
  const strip = (of: readonly Row[], at: number): HeadedTable | null => {
    const pairs = of[at] && stripPairs(of[at]);
    if (!pairs) return null;
    // A dash for a number is no label's: such a strip is cut here, where its gaps are known.
    const dashed = pairs.some(({ value }) => !/\d/.test(value[0]?.text ?? ''));
    return strippedTable(of, at, pairs) ?? (dashed ? { cells: pairs.map((pair) => ({ ...pair, sure: true })), rows: 1 } : null);
  };
  const headed = [recurringTable, namedTable, strip, badgeTable].map((find) => (at: number, row: Row): Found | null => {
    const found = find(rows, at, known);
    const table = found && withBonuses(rows, at, found);
    return table && { at, rows: table.rows, flow: { kind: 'table', cells: table.cells, row } };
  });
  const grid = (at: number, row: Row): Found | null => {
    const table = gridTableAt(rows, at, cellsOf);
    return table && { at, rows: table.rows, flow: { kind: 'grid', table, row } };
  };
  const [recurring, named, stripped, badges] = headed;
  for (const find of [recurring, named, stripped, grid, badges]) for (const [at, row] of rows.entries()) {
    const found = find?.(at, row);
    if (found) return found;
  }
  return null;
}

/** A column of labels with their values beside them; a line without a label goes on with the value above it, and what stands over the first value is no label. */
function labelColumn(rows: readonly Row[], middle: number): Flow[] {
  const cells: { label: Word[]; value: Word[]; sure: boolean }[] = [];
  const loose: Row[] = [];
  for (const row of rows) {
    const [label, value] = [row.words.filter((word) => word.x0 < middle), row.words.filter((word) => word.x0 >= middle)];
    const last = cells.at(-1);
    if (label.length > 0 && (value.length > 0 || last)) cells.push({ label, value, sure: true });
    else if (last) last.value.push(...value);
    else loose.push(row);
  }
  const [first] = rows;
  const before: Flow[] = loose.length > 0 ? [{ kind: 'rows', rows: loose, right: Math.max(...loose.map((row) => row.x1)) }] : [];
  return first ? [...before, { kind: 'table', cells, row: first }] : before;
}

/** The strip reads on with what stands over and under it, unless that is set in columns. */
function alongStrip(above: readonly Flow[], strip: Row, below: readonly Flow[], right: number): Flow[] {
  const [over, under] = [above.length === 1 ? above[0] : undefined, below.length === 1 ? below[0] : undefined];
  const joined = [...(over?.kind === 'rows' ? over.rows : []), strip, ...(under?.kind === 'rows' ? under.rows : [])];
  return [...(over?.kind === 'rows' ? [] : above), { kind: 'rows', rows: joined, right }, ...(under?.kind === 'rows' ? [] : below)];
}

/** The two columns of a gutter, one after the other. */
function columnsOf(rows: readonly Row[], gutter: Gutter, right: number, known: Recurring): Flow[] {
  const middle = (gutter.x0 + gutter.x1) / 2;
  if (gutter.labelled) return labelColumn(rows, middle);
  if (gutter.guessed || readsAcross(rows, middle)) return rows.map((row) => ({ kind: 'rows', rows: [row], right, unsure: true }));
  const side = (keep: (word: Word) => boolean): Row[] => rows.flatMap((row) => {
    const words = row.words.filter(keep);
    return words.length > 0 ? [rowOf(row.part, words)] : [];
  });
  return [...flowsOf(side((word) => word.x0 < middle), known, gutter.edge), ...flowsOf(side((word) => word.x0 >= middle), known, right)];
}

function shapedIn(rows: readonly Row[], table: Omit<CellTable, 'grid'> & { readonly grid?: GridTable | null } | null): Found | null {
  const row = table && rows[table.at];
  return row ? { at: table.at, rows: table.rows, flow: table.grid ? { kind: 'grid', table: table.grid, row } : { kind: 'table', cells: table.cells, row } } : null;
}

export function flowsOf(rows: readonly Row[], known: Recurring, edge?: number): Flow[] {
  if (rows.length === 0) return [];
  const part = rows.findIndex((row) => row.part !== rows[0]?.part);
  if (part > 0) return [...flowsOf(rows.slice(0, part), known, edge), ...flowsOf(rows.slice(part), known, edge)];
  const right = edge ?? Math.max(...rows.map((row) => row.x1));
  const read = (from: number, to?: number): Flow[] => flowsOf(rows.slice(from, to), known, right);
  const cut = ({ at, rows: count, flow }: Found): Flow[] => [...read(0, at), flow, ...read(at + count)];
  // A head of many names is no accident; one of a few is a table where nothing surer is.
  const wide = shapedIn(rows, groupStripsIn(rows) ?? numberedListIn(rows) ?? headedTableIn(rows, 9) ?? columnTableIn(rows));
  const table = wide ?? tableIn(rows, known) ?? shapedIn(rows, headedTableIn(rows, 4));
  if (table) return cut(table);
  if (rows.length === 1) return [{ kind: 'rows', rows, right }];
  const values = valueTableIn(rows);
  const line = values && rows[values.at];
  if (values && line) return [...read(0, values.at), { kind: 'table', cells: values.cells, row: line }, ...read(values.at + values.rows)];
  const strip = rows.findIndex(isStrip);
  const pairs = rows[strip];
  if (pairs) return alongStrip(read(0, strip), pairs, read(strip + 1), right);
  const [usual, narrow] = [gutterOf(rows, known), narrowGutterIn(rows)];
  const gutter = narrow && (!usual || !narrow.guessed && narrow.to - narrow.from > usual.to - usual.from) ? narrow : usual;
  if (!gutter) return [{ kind: 'rows', rows, right }];
  return [...read(0, gutter.from), ...columnsOf(rows.slice(gutter.from, gutter.to + 1), gutter, right, known), ...read(gutter.to + 1)];
}
