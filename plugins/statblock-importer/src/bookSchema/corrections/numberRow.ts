import type { Draft } from '../drafts';
import type { Word } from '../frameWords';
import { cellsOf, textOf } from '../printedLines';
import { styleOfAll, wordsOf } from './markedWords';

/**
 * Numbers printed side by side under pictures ("100  15  8", in a heart, a shield, a star) have no label to be found by.
 * One goes by its place in the row, and the row by how many numbers it has and how they are set.
 */

export interface RowPlace { readonly count: number; readonly at: number; readonly style: string }

const isNumber = (cell: readonly Word[]): boolean => /\d/.test(textOf(cell)) && !/\p{L}/u.test(textOf(cell));

/** The printed lines of a statblock, each as the cells without a letter on it. */
function numberRows(drafts: readonly Draft[]): Word[][][] {
  const middle = (word: Word): number => (word.y0 + word.y1) / 2;
  const rows: Word[][] = [];
  for (const word of drafts.flatMap(wordsOf).sort((a, b) => a.page - b.page || middle(a) - middle(b))) {
    const last = rows.at(-1)?.[0];
    if (last && last.page === word.page && Math.abs(middle(last) - middle(word)) < 0.4 * (word.y1 - word.y0)) rows.at(-1)?.push(word);
    else rows.push([word]);
  }
  return rows.map((row) => cellsOf(row.sort((a, b) => a.x0 - b.x0)).filter(isNumber));
}

/** The numbers on the printed line the word stands in. */
export const numbersBeside = (drafts: readonly Draft[], word: Word | undefined): number => numberRows(drafts).find((row) => row.some((cell) => word !== undefined && cell.includes(word)))?.length ?? 0;

/** Where the value stands among numbers side by side; `null` where it is no whole one of several. */
export function rowPlaceOf(drafts: readonly Draft[], value: readonly Word[]): RowPlace | null {
  for (const row of numberRows(drafts)) {
    const at = row.findIndex((cell) => cell.length === value.length && cell.every((word) => value.includes(word)));
    if (at >= 0) return row.length > 1 ? { count: row.length, at, style: styleOfAll(value) } : null;
  }
  return null;
}

/** The number at that place of the one row set alike in another statblock. */
export function numberAt(drafts: readonly Draft[], { count, at, style }: RowPlace): Word[] | null {
  const alike = numberRows(drafts).filter((row) => row.length === count && row.every((cell) => styleOfAll(cell) === style));
  const own = alike.length === 1 ? alike[0]?.[at] : undefined;
  return own && homeOf(drafts, own)?.kind !== 'name' ? own : null;
}

const homeOf = (drafts: readonly Draft[], number: readonly Word[]): Draft | undefined => drafts.find((draft) => number.every((word) => wordsOf(draft).includes(word)));

/** The number was read as a value under a label already, or is cut apart. A number is no name for the ones behind it, whatever the cutting took it for. */
export function isNamed(drafts: readonly Draft[], number: readonly Word[]): boolean {
  const home = homeOf(drafts, number);
  return !home || home.typed !== undefined || /\p{L}/u.test(textOf(home.label));
}
