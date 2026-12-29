import type { Row, Word } from './frameWords';
import type { GridTable } from './frameTables';
import type { TableCells } from './headedTables';
import { lookOf } from './printedLines';
import { cellsOf, cellText, labelLike, placedUnder, spanOf, TABLE_GAP_EM } from './rowCells';

/**
 * Tables told by their shape alone: rows whose cells stay in the same columns, however many lines a cell takes. What the
 * cells of a line or of a column have in common tells which way the table is read.
 */

export interface Column { readonly x0: number; readonly x1: number }
/** The words of one line of the table, column by column. */
export type Band = readonly (readonly Word[])[];

/** The columns once a row joins them: what stands over or under each other is one column. */
export function withRow(columns: readonly Column[], row: Row): Column[] {
  const spans = [...columns, ...cellsOf(row, TABLE_GAP_EM).map((cell): Column => ({ x0: spanOf(cell)[0], x1: spanOf(cell)[1] }))].sort((a, b) => a.x0 - b.x0);
  const least = 0.4 * (row.words[0]?.size ?? 9);
  const out: { x0: number; x1: number }[] = [];
  for (const span of spans) {
    const last = out.at(-1);
    if (last && span.x0 - last.x1 < least) last.x1 = Math.max(last.x1, span.x1);
    else out.push({ ...span });
  }
  return out;
}

/** Boxes of letters stand higher than the letters: lines stand beside each other where their middles overlap. */
export function beside(row: Row, top: number, bottom: number): boolean {
  const inset = (row.y1 - row.y0) / 6;
  return Math.min(row.y1 - inset, bottom) > Math.max(row.y0 + inset, top);
}

export const bandOf = (rows: readonly Row[], columns: readonly Column[]): Band => columns.map(({ x0, x1 }) => rows.flatMap((row) => row.words.filter((word) => word.x0 >= x0 - 1 && word.x1 <= x1 + 1)));

/** Numbers in most of its cells: a line of its own, though it leaves columns free. */
function numbered(row: Row): boolean {
  const cells = cellsOf(row, TABLE_GAP_EM);
  return cells.length >= 3 && cells.filter((cell) => /^[+\u2212\u2013-]?\d/.test(cellText(cell))).length >= 0.5 * cells.length;
}

/** The rows as lines of the table: one that fills most columns begins a line, those that fill few go on with it, or with the next where they stand beside it. */
function bandsOf(rows: readonly Row[], cut: (row: Row) => Band): Band[] {
  const cells = rows.map(cut);
  const full = rows.map((row, at) => (cells[at] ?? []).filter((cell) => cell.length > 0).length >= 0.75 * (cells[at]?.length ?? 1) || numbered(row));
  const lines: Row[][] = [];
  rows.forEach((row, at) => {
    const next = rows[at + 1];
    const last = lines.at(-1);
    const opened = last?.some((each) => full[rows.indexOf(each)]) ?? false;
    const early = !full[at] && opened && next !== undefined && full[at + 1] === true && beside(row, next.y0, next.y1) && !last?.some((each) => beside(row, each.y0, each.y1));
    if (!last || early || (full[at] && opened)) lines.push([row]);
    else last.push(row);
  });
  return lines.map((line) => (cells[0] ?? []).map((_, column) => line.flatMap((row) => cells[rows.indexOf(row)]?.[column] ?? [])));
}

/** What kind of thing a cell says: a number, dice, a share, or words by their first and last. */
function sortOf(cell: readonly Word[]): string {
  const text = cellText(cell);
  if (/^[+\u2212\u2013-]?\d+([.,/]\d+)?$/.test(text)) return 'number';
  if (/^\d*[dDwW]\d+/.test(text)) return 'dice';
  if (/^\d+\s?%$/.test(text)) return 'share';
  return cell.at(-1)?.text.toLowerCase() ?? '';
}

/** How much the cells of each list are of one sort. */
function alike(lists: readonly (readonly (readonly Word[])[])[]): number {
  const shares = lists.map((list) => {
    const sorts = list.filter((cell) => cell.length > 0).map(sortOf);
    const most = Math.max(0, ...[...new Set(sorts)].map((sort) => sorts.filter((other) => other === sort).length));
    return sorts.length < 2 ? 0 : (most - 1) / (sorts.length - 1);
  });
  return shares.reduce((sum, share) => sum + share, 0) / Math.max(1, shares.length);
}

/** The rows from `at` whose cells keep to the same columns. */
function reach(rows: readonly Row[], at: number, least: number): { rows: Row[]; columns: Column[] } | null {
  const [first] = rows.slice(at);
  if (!first) return null;
  let columns = withRow([], first);
  if (columns.length < least) return null;
  let [to, bottom] = [at, first.y1];
  for (let next = at + 1; next < rows.length; next++) {
    const row = rows[next];
    if (!row || row.part !== first.part || row.y0 - bottom > 1.2 * (row.y1 - row.y0)) break;
    const wider = withRow(columns, row);
    if (wider.length !== columns.length) break;
    columns = wider;
    to = next;
    bottom = Math.max(bottom, row.y1);
  }
  return { rows: rows.slice(at, to + 1), columns };
}

export interface CellTable { readonly at: number; readonly rows: number; readonly grid: GridTable | null; readonly cells: readonly TableCells[] }

/** Entries set side by side, each a column under its name: every line says the same thing of all of them. */
function columnsRead(bands: readonly Band[]): TableCells[] | null {
  const [head, ...body] = bands;
  if (!head || body.length < 3 || head.length < 3 || !head.every((cell) => cell.length > 0 && !/\d/.test(cellText(cell)))) return null;
  // A line set as the names are begins another table.
  const looks = bands.map((band) => new Set(band.flatMap((cell) => cell.slice(0, 1).map(lookOf))));
  const named = [...(looks[0] ?? [])];
  if (named.length === 1 && !looks[1]?.has(named[0] ?? '') && looks.slice(2).some((own) => own.size === 1 && own.has(named[0] ?? ''))) return null;
  const across = alike(body);
  const down = alike(head.map((_, column) => body.map((band) => band[column] ?? [])));
  if (across < 0.4 || across < 1.5 * down || body.some((band) => band.filter((cell) => cell.length > 0).length < 0.75 * head.length)) return null;
  return head.map((label, column) => ({ label, value: body.flatMap((band) => band[column] ?? []), sure: true }));
}

/** Whether a row names columns: mostly names, some of which may be shares ("L  M  P  100%  75%"). */
export function headLike(cells: readonly (readonly Word[])[]): boolean {
  const names = cells.filter(labelLike).length;
  const capital = cells.filter((cell) => !/^\p{Ll}/u.test(cellText(cell))).length;
  return names >= 0.6 * cells.length && capital >= 0.8 * cells.length && cells.every((cell) => labelLike(cell) || /^\d+\s?%$/.test(cellText(cell)));
}

/** The rows under a head whose cells each stand under one name of it. */
function underHead(rows: readonly Row[], at: number, names: readonly (readonly Word[])[]): Row[] {
  const middles = names.map((name) => (spanOf(name)[0] + spanOf(name)[1]) / 2);
  const under: Row[] = [];
  let bottom = rows[at]?.y1 ?? 0;
  for (const row of rows.slice(at + 1)) {
    const cells = cellsOf(row, TABLE_GAP_EM);
    const wide = cells.some((cell) => middles.filter((middle) => middle > spanOf(cell)[0] && middle < spanOf(cell)[1]).length > 1);
    if (wide || row.part !== rows[at]?.part || row.y0 - bottom > 1.2 * (row.y1 - row.y0) || (cells.length >= 3 && headLike(cells))) break;
    under.push(row);
    bottom = Math.max(bottom, row.y1);
  }
  return under;
}

/** Lines under a head that names their columns; one line alone gives each name its value. */
function headedAt(rows: readonly Row[], at: number, least: number): CellTable | null {
  const head = rows[at] ? cellsOf(rows[at], TABLE_GAP_EM) : [];
  if (head.length < least || !headLike(head)) return null;
  const own = underHead(rows, at, head);
  const body = bandsOf(own, (row) => placedUnder(head, cellsOf(row, TABLE_GAP_EM)));
  const [first] = body;
  const said = body.flat().filter((cell) => cell.length > 0);
  if (!first || said.length < 0.5 * head.length || said.filter((cell) => /\d/.test(cellText(cell))).length < 0.5 * said.length) return null;
  const size = { at, rows: own.length + 1 };
  if (body.length === 1) return { ...size, grid: null, cells: head.map((label, column) => ({ label, value: first[column] ?? [], sure: true })) };
  const entries = body.map((band) => {
    const from = band.findIndex((cell) => cell.length > 0);
    return { name: band[from] ?? [], cells: band.flatMap((words, column) => (column > from && words.length > 0 ? [{ column: head[column] ?? [], words }] : [])) };
  });
  return { ...size, grid: { columns: head, entries, rows: own.length + 1 }, cells: [] };
}

function tableAt(rows: readonly Row[], at: number): CellTable | null {
  const found = reach(rows, at, 3);
  if (!found || found.rows.length < 2) return null;
  const cells = columnsRead(bandsOf(found.rows, (row) => bandOf([row], found.columns)));
  return cells && { at, rows: found.rows.length, grid: null, cells };
}

const firstOf = (rows: readonly Row[], find: (rows: readonly Row[], at: number) => CellTable | null): CellTable | null => {
  for (const at of rows.keys()) {
    const found = find(rows, at);
    if (found) return found;
  }
  return null;
};

/** The first table of the rows whose columns are its entries. */
export const columnTableIn = (rows: readonly Row[]): CellTable | null => firstOf(rows, tableAt);
/** The first table of the rows under a head of at least so many names. */
export const headedTableIn = (rows: readonly Row[], least: number): CellTable | null => firstOf(rows, (own, at) => headedAt(own, at, least));
