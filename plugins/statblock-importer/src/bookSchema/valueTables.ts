import type { Row, Word } from './frameWords';
import type { TableCells } from './headedTables';
import { bandOf, beside, withRow, type Band, type Column } from './cellTables';
import { cellsOf, TABLE_GAP_EM } from './rowCells';

/**
 * Tables without a head, told by a column that holds nothing but bare values: it says nothing without the cells beside
 * it, so its rows are read across, however the cells wrap and on whichever side of its names a value stands.
 */

export interface ValueTable {
  readonly at: number;
  readonly rows: number;
  /** Line by line, each name with what stands in its line. */
  readonly cells: readonly TableCells[];
}

export const BARE = /^(?:[+\u2212\u2013-]?\d+(?:[/.,+\u2212\u2013-]\d+)*[%*+]?|\d*[dDwW]\d+(?:[+\u2212\u2013-]\d+)?|\(\d+\)|[\u2014\u2013-])$/;
/** "42", "42 %", "6 (12)": a number with its short unit or another number in brackets behind it. */
const bare = ([first, second, ...more]: readonly Word[]): boolean => first !== undefined && BARE.test(first.text) && more.length === 0 && (second === undefined || /^(?:%|\p{L}{1,2}\.?|\([+\u2212\u2013-]?\d+\))$/u.test(second.text));

interface Line { rows: Row[]; top: number; bottom: number }

/** The rows as lines of the table: what stands beside each other, though a cell takes several rows. */
function linesOver(rows: readonly Row[]): Line[] {
  const lines: Line[] = [];
  for (const row of rows) {
    const inset = (row.y1 - row.y0) / 6;
    const last = lines.at(-1);
    if (last && (beside(row, last.top, last.bottom) || (row.words.length > 0 && wrapsUnder(row, last.bottom + inset) && cellsOf(row, TABLE_GAP_EM).length === 1))) {
      last.rows.push(row);
      last.bottom = Math.max(last.bottom, row.y1 - inset);
    } else lines.push({ rows: [row], top: row.y0 + inset, bottom: row.y1 - inset });
  }
  return lines;
}

/** A name with the value before it takes what is set behind the name in brackets as part of the value. */
function mirrored(value: readonly Word[], name: readonly Word[]): TableCells {
  const bracket = name.findIndex((word, at) => at > 0 && word.text.startsWith('('));
  const end = bracket < 0 ? name.length : bracket;
  return { label: name.slice(0, end), value: [...value, ...name.slice(end)], sure: true };
}

/** Pairs side by side in the order they are read: down one column and then the next where that is the longer way, else along the lines. */
function inOrder(lines: readonly (readonly TableCells[])[]): TableCells[] {
  const across = lines[0]?.length ?? 0;
  if (lines.length < 2 * across) return lines.flat();
  return Array.from({ length: across }, (_, column) => lines.flatMap((line) => line[column] ?? [])).flat();
}

/** How the columns take turns: names and values, values and names, or one name for the whole line. */
function cellsIn(bands: readonly Band[], valued: readonly boolean[]): TableCells[] | null {
  const inTurn = (first: boolean): boolean => valued.length % 2 === 0 && valued.every((own, at) => own === (at % 2 === 0) === first);
  const pairs = (each: (left: readonly Word[], right: readonly Word[]) => TableCells): TableCells[] => {
    const lines = bands.map((band) => valued.flatMap((_, at) => (at % 2 === 0 ? [each(band[at] ?? [], band[at + 1] ?? [])] : [])));
    return inOrder(lines).filter(({ label, value }) => label.length + value.length > 0);
  };
  if (inTurn(false)) return pairs((label, value) => ({ label, value, sure: true }));
  if (inTurn(true)) return pairs(mirrored);
  // A value that follows other words has its label among them.
  if (valued[0] !== false || valued[1] !== true || valued.length < 3) return null;
  return bands.map(([label = [], ...rest]) => ({ label, value: rest.flat(), sure: true }));
}

/** The rest of a name that takes two lines of its cell. */
const wrapsUnder = (row: Row, bottom: number): boolean => /^[\p{Ll}(]/u.test(row.words[0]?.text ?? '') && row.y0 - bottom < 0.3 * (row.y1 - row.y0);

/** The rows from `at` that keep the columns the first of them has. */
function reach(rows: readonly Row[], at: number): { to: number; columns: Column[] } | null {
  const first = rows[at];
  if (!first) return null;
  let columns = withRow([], first);
  if (columns.length < 2) return null;
  let [to, bottom] = [at, first.y1];
  for (let next = at + 1; next < rows.length; next++) {
    const row = rows[next];
    if (!row || row.part !== first.part || row.y0 - bottom > 1.5 * (row.y1 - row.y0)) break;
    const wider = withRow(columns, row);
    // A line alone under the table is its own, unless it stands beside one of the table's.
    if (wider.length < columns.length || (cellsOf(row, TABLE_GAP_EM).length < 2 && !wrapsUnder(row, bottom) && !beside(row, first.y0, bottom - (row.y1 - row.y0) / 6) && !(rows[next + 1] && beside(row, rows[next + 1]?.y0 ?? 0, rows[next + 1]?.y1 ?? 0)))) break;
    columns = wider;
    to = next;
    bottom = Math.max(bottom, row.y1);
  }
  return { to, columns };
}

function tableAt(rows: readonly Row[], start: number): ValueTable | null {
  const found = reach(rows, start);
  if (!found) return null;
  const [first, above] = [rows[start], rows[start - 1]];
  // The first line of a cell stands over the row it belongs to.
  const joined = first && above ? withRow(found.columns, above) : found.columns;
  const at = first && above && above.part === first.part && beside(above, first.y0, first.y1) && joined.length === found.columns.length ? start - 1 : start;
  const columns = at < start ? joined : found.columns;
  const bands = linesOver(rows.slice(at, found.to + 1)).map((line) => bandOf(line.rows, columns));
  const valued = columns.map((_, column) => {
    const own = bands.flatMap((band) => (band[column]?.length ? [band[column]] : []));
    return own.length >= 2 && own.filter(bare).length >= 0.8 * own.length;
  });
  const whole = bands.filter((band) => band.every((cell) => cell.length > 0)).length;
  if (!valued.includes(true) || !valued.includes(false) || whole < Math.max(2, 0.6 * bands.length) || (valued.length === 2 && whole < 3)) return null;
  const cells = cellsIn(bands, valued);
  return cells && cells.every(({ label }) => label.length > 0) ? { at, rows: found.to + 1 - at, cells } : null;
}

/** The first such table of the rows. */
export function valueTableIn(rows: readonly Row[]): ValueTable | null {
  for (const at of rows.keys()) {
    const found = tableAt(rows, at);
    if (found) return found;
  }
  return null;
}
