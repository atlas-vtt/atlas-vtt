import type { Row, Word } from './frameWords';

/** A table under a row of column names: each line is an entry named by its first cell; names that come round again ("Statistic Value Statistic Value") are tables side by side. */

export interface TableEntry {
  readonly name: readonly Word[];
  readonly cells: readonly { readonly column: readonly Word[]; readonly words: readonly Word[] }[];
}

export interface GridTable {
  /** The names of one table's columns, the first over the names of the lines. */
  readonly columns: readonly (readonly Word[])[];
  readonly entries: readonly TableEntry[];
  /** Rows it takes, the header's included. */
  readonly rows: number;
}

const text = (words: readonly Word[]): string => words.map((word) => word.text).join(' ');
const centre = (words: readonly Word[]): number => ((words[0]?.x0 ?? 0) + (words.at(-1)?.x1 ?? 0)) / 2;

export function gridTableAt(rows: readonly Row[], at: number, cellsOf: (row: Row, gap?: number) => Word[][]): GridTable | null {
  const head = rows[at];
  if (!head) return null;
  const columns = cellsOf(head, 0.6);
  if (columns.length < 3 || !columns.every((cell) => cell.length <= 3 && /^(\(?\p{L}[\p{L}\d.&/#' -]*\)?|%|[\p{L}/]+)$/u.test(text(cell)))) return null;
  if (columns.some((cell) => cell.some((word) => /^[+\-\u2212\u2013]?\d/.test(word.text)))) return null;
  const again = columns.findIndex((cell, index) => index > 0 && text(cell) === text(columns[0] ?? []));
  const width = again > 0 ? again : columns.length;
  const entries: TableEntry[] = [];
  let taken = 1;
  for (const row of rows.slice(at + 1)) {
    const before = rows[at + taken - 1];
    const cells = cellsOf(row, 0.6);
    const [last, second] = [entries.at(-1), columns[1]?.[0]];
    // The rest of a name that wraps in its cell, set in under it.
    if (last && before && second && width === columns.length && row.part === head.part && cells.length === 1 && row.x1 < second.x0 && row.y0 - before.y1 < 0.6 * (row.y1 - row.y0) && ((row.x0 > (last.name[0]?.x0 ?? 0) + 0.4 * (row.words[0]?.size ?? 9) && Math.abs(centre(row.words) - centre(last.name)) > 1.5) || /^[(\p{Ll}]/u.test(text(row.words)))) {
      entries[entries.length - 1] = { ...last, name: [...last.name, ...row.words] };
      taken++;
      continue;
    }
    if (!before || row.part !== head.part || row.y0 - before.y1 > 1.2 * (row.y1 - row.y0) || cells.length < 2 || cells.length > columns.length + 1 || row.x0 < head.x0 - 1.5 * (head.words[0]?.size ?? 9) || !cells.slice(1).some((cell) => /\d/.test(text(cell)))) break;
    const placed = columns.map((): Word[] => []);
    cells.forEach((cell, index) => {
      const nearest = columns.reduce((best, column, each) => (Math.abs(centre(column) - centre(cell)) < Math.abs(centre(columns[best] ?? []) - centre(cell)) ? each : best), 0);
      // The first cell names the line however far it runs; the one that opens a second table names that one.
      // A number that stands under another name is that one's: the line has none.
      const named = nearest === 0 || !/^[+\-\u2212\u2013]?\d+$/.test(text(cell));
      const own = index === 0 && named ? 0 : Math.max(1, nearest);
      placed[own]?.push(...cell);
    });
    for (let from = 0; from < columns.length; from += width) {
      const [name = [], ...values] = placed.slice(from, from + width);
      const filled = values.map((words, index) => ({ column: columns[from + 1 + index] ?? [], words })).filter((cell) => cell.words.length > 0);
      if (name.length > 0 || filled.length > 0) entries.push({ name, cells: filled });
    }
    taken++;
  }
  // One line under names is a table only where its name is a word and the rest are numbers.
  return entries.length >= 2 || (taken === 2 && width >= 3 && entries.length === 1 && /^\p{L}{3}/u.test(text(entries[0]?.name ?? [])) && (entries[0]?.cells.length ?? 0) >= 2) ? { columns: columns.slice(0, width), entries, rows: taken } : null;
}
