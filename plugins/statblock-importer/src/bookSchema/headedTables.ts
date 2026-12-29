import type { Row, Word } from './frameWords';
import { apart, cellsOf, cellText, labelLike, placedUnder, recurringKey, stackedCells, TABLE_GAP_EM, valueLike, type Recurring } from './rowCells';

/** Tables in which each value stands under its label, or over it. */

export interface TableCells {
  readonly label: readonly Word[];
  readonly value: readonly Word[];
  /** The row holds as many values as labels, one under each; else each word went to the nearest label. */
  readonly sure: boolean;
}

/** A table that begins at a row, and how many rows it takes. */
export interface HeadedTable { readonly cells: readonly TableCells[]; readonly rows: number }

const paired = (labels: readonly (readonly Word[])[], values: readonly (readonly Word[])[], sure: boolean): TableCells[] => labels.map((label, index) => ({ label, value: values[index] ?? [], sure }));

const height = (row: Row): number => row.y1 - row.y0;

/**
 * The cells under their names, one each and half of them with a number: a table, though no other statblock confirms its
 * head. A name set over the middle of two cells has both.
 */
function standUnder(labels: readonly (readonly Word[])[], cells: readonly (readonly Word[])[]): Word[][] | null {
  const numbers = cells.filter((cell) => /\d|^[\u2013\u2014-]$/.test(cellText(cell))).length;
  if (labels.length < 4 || cells.length < labels.length || cells.length > labels.length + 2 || numbers < 0.5 * cells.length) return null;
  const placed = placedUnder(labels, cells);
  const under = (cell: readonly Word[], index: number): boolean => cell.length > 0 && apart(labels[index] ?? [], cell) < 2 * (cell[0]?.size ?? 9);
  return placed.every(under) ? placed : null;
}

/** Names in one row with their values in the next, cell under cell. */
export function namedTable(rows: readonly Row[], at: number): HeadedTable | null {
  const [above, below, next] = [rows[at], rows[at + 1], rows[at + 2]];
  if (!above || !below || above.part !== below.part || below.y0 - above.y1 > 1.6 * height(above)) return null;
  const labels = cellsOf(above, TABLE_GAP_EM);
  if (labels.length < 3 || !labels.every(labelLike)) return null;
  const cells = cellsOf(below, TABLE_GAP_EM);
  const goesOn = next !== undefined && cellsOf(next, TABLE_GAP_EM).length >= 0.75 * labels.length;
  // One line of numbers, or the scores and their modifiers; three lines are a list whose first column counts.
  const lines = rows.slice(at + 1, at + 4).filter((row) => row.part === above.part && rowUnder(labels, row)?.every(valueLike) === true).length;
  // Two lines of modifiers are two entries as well: a score has one.
  const signed = (row: Row | undefined): boolean => row !== undefined && cellsOf(row, TABLE_GAP_EM).filter((cell) => /^[+\u2212\u2013-]\d/.test(cellText(cell))).length > 0.5 * labels.length;
  if (lines === 3 || (lines === 2 && signed(below) && signed(next))) return null;
  if (cells.length === labels.length && cells.every(valueLike)) return { cells: paired(labels, cells, true), rows: 2 };
  const under = goesOn ? null : standUnder(labels, cells);
  if (under) return { cells: paired(labels, under, true), rows: 2 };
  const words = placedUnder(labels, below.words.map((word) => [word]));
  return words.every((cell) => cell.length > 0 && valueLike(cell)) ? { cells: paired(labels, words, false), rows: 2 } : null;
}

/** The cells of a row where one stands under each of `over`; null for any other row. */
function rowUnder(over: readonly (readonly Word[])[], row: Row | undefined): Word[][] | null {
  const cells = row ? cellsOf(row, TABLE_GAP_EM) : [];
  return cells.length === over.length && cells.every((cell, index) => apart(over[index] ?? [], cell) < (cell[0]?.size ?? 9)) ? cells : null;
}

/** Another line of a list under these labels: a name in the first column and numbers under some of the others. */
function nextEntry(labels: readonly (readonly Word[])[], row: Row): boolean {
  const [name, ...cells] = cellsOf(row, TABLE_GAP_EM);
  const under = (cell: readonly Word[]): boolean => labels.slice(1).some((label) => apart(label, cell) < (cell[0]?.size ?? 9));
  return name !== undefined && /^\p{L}/u.test(cellText(name)) && cells.length >= 2 && cells.every((cell) => under(cell) && /\d/.test(cellText(cell)));
}

const isBonus = (cell: readonly Word[]): boolean => /^\(?[+\u2212\u2013-]\d+\)?$|^\(?\d+\)?$/.test(cellText(cell));

/** A further row of numbers under a table's values, one under each: the modifiers of the scores. */
export function withBonuses(rows: readonly Row[], at: number, table: HeadedTable): HeadedTable {
  const [last, next] = [rows[at + table.rows - 1], rows[at + table.rows]];
  if (!last || !next || last.part !== next.part || next.y0 - last.y1 > height(next)) return table;
  const under = rowUnder(table.cells.map((cell) => (cell.value.length > 0 ? cell.value : cell.label)), next);
  if (!under?.every(isBonus) || table.cells.length < 3) return table;
  return { cells: table.cells.map((cell, index) => ({ ...cell, value: [...cell.value, ...(under[index] ?? [])] })), rows: table.rows + 1 };
}

/** "STR 8   DEX 18   CON 8" over "-1   +4   -1": each name with its score, and the modifier under both. */
export function strippedTable(rows: readonly Row[], at: number, pairs: readonly { readonly label: readonly Word[]; readonly value: readonly Word[] }[]): HeadedTable | null {
  const next = rows[at + 1];
  const under = rowUnder(pairs.map(({ label, value }) => [...label, ...value]), next);
  if (!under?.every(isBonus)) return null;
  return { cells: pairs.map(({ label, value }, index) => ({ label, value: [...value, ...(under[index] ?? [])], sure: true })), rows: 2 };
}

/** A head, or a line of values, is set on at most so many lines. */
const MOST_LINES = 3;

const near = (row: Row, before: Row): boolean => row.part === before.part && row.y0 - before.y1 < 1.2 * height(row);

/** How many rows from `at` on follow each other closely and all pass. */
function run(rows: readonly Row[], at: number, passes: (row: Row, before: Row | undefined) => boolean): number {
  let count = 0;
  for (let row = rows[at]; row && count < MOST_LINES; row = rows[at + count]) {
    const before = rows[at + count - 1];
    if ((count > 0 && before && !near(row, before)) || !passes(row, count > 0 ? before : undefined)) break;
    count++;
  }
  return count;
}

/** The widest a column can be: from the middle of one name to the middle of the next. */
function widestColumn(labels: readonly (readonly Word[])[]): number {
  const middles = labels.map((label) => ((label[0]?.x0 ?? 0) + (label.at(-1)?.x1 ?? 0)) / 2);
  return Math.max(...middles.slice(1).map((x, index) => x - (middles[index] ?? x)));
}

/**
 * A head that comes back word for word in the other statblocks, on one line or several, over cells that differ from one
 * to the next: a table, whatever its names look like ("100%  75%", "Avg Hit" over "Points").
 */
export function recurringTable(rows: readonly Row[], at: number, known: Recurring): HeadedTable | null {
  // A line of numbers that comes back is no head: all of them happen to be as fast.
  const recurs = (row: Row): boolean => known.rows.has(recurringKey(row.words)) && !cellsOf(row, TABLE_GAP_EM).some((cell) => /^\(?[+\u2212\u2013-]?\d*[dDwW]?\d+(?:[+\u2212\u2013-]\d+)?\)?$/.test(cellText(cell)));
  const heads = run(rows, at, recurs);
  const labels = stackedCells(rows.slice(at, at + heads), TABLE_GAP_EM);
  const [first, over] = [rows[at + heads], rows[at + heads - 1]];
  if (heads === 0 || labels.length < 3 || !first || !over || !near(first, over)) return null;
  // What wraps inside a cell is no wider than its column; anything wider is the next line of the statblock.
  const widest = widestColumn(labels);
  const narrow = (row: Row): boolean => cellsOf(row, TABLE_GAP_EM).every((cell) => (cell.at(-1)?.x1 ?? 0) - (cell[0]?.x0 ?? 0) <= widest);
  const lines = rows.slice(at + heads, at + heads + run(rows, at + heads, (row, before) => !recurs(row) && (!before || row.y0 < before.y1 - 1 || narrow(row))));
  // Several full lines under one head are entries of a list, each with its name.
  const full = lines.filter((row) => cellsOf(row, TABLE_GAP_EM).length >= 0.75 * labels.length).length;
  const after = rows[at + heads + lines.length];
  const goesOn = after !== undefined && near(after, rows[at + heads + lines.length - 1] ?? over) && (rowUnder(labels, after) !== null || nextEntry(labels, after));
  if (lines.length === 0 || full > 1 || goesOn) return null;
  const values = placedUnder(labels, stackedCells(lines, TABLE_GAP_EM));
  if (values.filter((value) => value.length > 0).length < 0.75 * labels.length) return null;
  return { cells: paired(labels, values, true), rows: heads + lines.length };
}

const isNumber = (row: Row | undefined): boolean => row !== undefined && row.words.length <= 2 && /^[+\u2212\u2013-]?\d+[%+]?$/.test(cellText(row.words));
const isName = (row: Row | undefined): boolean => row !== undefined && cellsOf(row).length === 1 && labelLike(row.words);

/**
 * Numbers and labels in turn down a narrow column, as beside or under the badges of a card. A run that begins with a number
 * has its labels under the values, one that begins with a label has them above.
 */
export function badgeTable(rows: readonly Row[], at: number): HeadedTable | null {
  const numberFirst = isNumber(rows[at]);
  const fits = (index: number): boolean => rows[at + index]?.part === rows[at]?.part && ((index % 2 === 0) === numberFirst ? isNumber(rows[at + index]) : isName(rows[at + index]));
  let length = 0;
  while (fits(length)) length++;
  const count = Math.floor(length / 2);
  // A number over the run belongs to its first label, and a label left over at its end to the last number: the labels stand under their values.
  if (count < 2 || (!numberFirst && (isNumber(rows[at - 1]) || length % 2 === 1))) return null;
  const cells = Array.from({ length: count }, (_, index): TableCells => {
    const [upper, lower] = [rows[at + 2 * index]?.words ?? [], rows[at + 2 * index + 1]?.words ?? []];
    return numberFirst ? { label: lower, value: upper, sure: true } : { label: upper, value: lower, sure: true };
  });
  return { cells, rows: 2 * count };
}
