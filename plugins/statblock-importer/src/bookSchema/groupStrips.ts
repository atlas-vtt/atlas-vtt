import type { Row, Word } from './frameWords';
import type { TableCells } from './headedTables';
import { cellText } from './rowCells';

/**
 * Lines of names each followed by as many numbers ("STR 8 -1 -1   DEX 15 +2 +2"): whatever head stands over the numbers,
 * a name's own are those behind it.
 */

const NUMBER = /^\(?[+\u2212\u2013-]?\d+\)?$/;
const NAME = /^\p{L}[\p{L}.'\u2019]*:?$/u;

function groupsOf(row: Row): TableCells[] | null {
  const groups: { label: Word[]; value: Word[] }[] = [];
  for (const word of row.words) {
    const last = groups.at(-1);
    if (NUMBER.test(word.text)) {
      if (!last) return null;
      last.value.push(word);
    } else if (!NAME.test(word.text)) return null;
    else if (last && last.value.length === 0) last.label.push(word);
    else groups.push({ label: [word], value: [] });
  }
  const count = groups[0]?.value.length ?? 0;
  if (groups.length < 2 || count < 2 || count > 4 || !groups.every((group) => group.value.length === count && group.label.length <= 3)) return null;
  return groups.map((group) => ({ ...group, sure: true }));
}

/** The first such lines of the rows, those that follow each other together. */
export function groupStripsIn(rows: readonly Row[]): { readonly at: number; readonly rows: number; readonly cells: readonly TableCells[] } | null {
  const at = rows.findIndex((row) => groupsOf(row) !== null);
  if (at < 0) return null;
  const cells: TableCells[] = [];
  let count = 0;
  for (const row of rows.slice(at)) {
    const own = row.part === rows[at]?.part ? groupsOf(row) : null;
    if (!own) break;
    cells.push(...own);
    count++;
  }
  return new Set(cells.map((cell) => cellText(cell.label))).size === cells.length ? { at, rows: count, cells } : null;
}
