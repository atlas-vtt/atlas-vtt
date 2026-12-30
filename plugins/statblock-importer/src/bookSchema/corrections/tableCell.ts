import type { Draft } from '../drafts';
import type { Word } from '../frameWords';
import { keyOf, textOf } from '../printedLines';

/**
 * A number in a table as printed goes by the names of its line and of its column: in another statblock's table under the
 * same names it is the number of the same cell. Pure.
 */

const hasDigit = (word: Word): boolean => /\d/.test(word.text);
/** What is said in a cell beside its numbers. */
const namesOf = (cells: readonly (readonly Word[])[]): string => cells.map((cell) => keyOf(textOf(cell.filter((word) => !hasDigit(word) && !word.symbol)))).join('|');

interface Cell { readonly table: string; readonly line: string; readonly column: number; readonly nth: number; readonly number: Word }

/** Every number of the statblock's tables with the names it goes by: the first line's, its own line's, and which of the cell's it is. */
function cellsOf(drafts: readonly Draft[]): Cell[] {
  return drafts.flatMap(({ grid }) => (grid?.rows ?? []).flatMap((row) => row.flatMap((cell, column) => cell.filter(hasDigit).map((number, nth) => ({ table: namesOf(grid?.rows[0] ?? []), line: namesOf(row), column, nth, number })))));
}

/** How the number `number` is found in another statblock; `null` where it stands in no table, or its line has no name to go by. */
export function sameCell(drafts: readonly Draft[], number: Word): ((own: readonly Draft[]) => Word | null) | null {
  const cell = cellsOf(drafts).find((each) => each.number === number);
  if (!cell || !/\p{L}/u.test(cell.line)) return null;
  return (own) => {
    const [found, second] = cellsOf(own).filter((each) => each.table === cell.table && each.line === cell.line && each.column === cell.column && each.nth === cell.nth);
    return found && !second ? found.number : null;
  };
}
