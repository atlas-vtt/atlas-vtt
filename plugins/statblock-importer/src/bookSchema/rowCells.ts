import type { Row, Word } from './frameWords';

/** The cells of rows: what a wide space parts, what a label or a value looks like, and which cell stands under which. */

export const GAP_EM = 0.9;
/** Cells of a table stand closer than columns of text. */
export const TABLE_GAP_EM = 0.5;

const smaller = (word: Word | undefined, other: Word | undefined): number => Math.min(word?.size ?? 9, other?.size ?? 9);

/** The least space that parts two columns between these words. */
export const columnGap = (left: Word, right: Word, em = GAP_EM): number => em * smaller(left, right);

/** The row cut at its gaps. */
export function cellsOf(row: Row, gap = GAP_EM): Word[][] {
  const cells: Word[][] = [];
  for (const word of row.words) {
    const cell = cells.at(-1);
    const last = cell?.at(-1);
    if (cell && last && word.x0 - last.x1 <= gap * smaller(last, word)) cell.push(word);
    else cells.push([word]);
  }
  return cells;
}

/** The cells between the outermost edges of two sides of a row. */
export const cellsIn = (words: readonly Word[], gap = GAP_EM): Word[][] => (words.length === 0 ? [] : cellsOf({ part: 0, words, x0: 0, x1: 0, y0: 0, y1: 0 }, gap));

export const cellText = (words: readonly Word[]): string => words.map((word) => word.text).join(' ');
export const labelLike = (words: readonly Word[]): boolean => words.length <= 3 && /^\p{L}[\p{L}.&/#'\u2019 -]*[*\u2020\u2021]?:?$/u.test(cellText(words));
export const valueLike = (words: readonly Word[]): boolean => words.length <= 5 && /^[+\-\u2212\u2013(]?\s?(\d|[\u2014\u2013-]$)/u.test(cellText(words));

/** From the left edge of the leftmost word to the right edge of the rightmost. */
export const spanOf = (words: readonly Word[]): [x0: number, x1: number] => [Math.min(...words.map((word) => word.x0)), Math.max(...words.map((word) => word.x1))];

/** How far a cell stands from being under a label: by the edges or the middle, whichever the column is set by. */
export function apart(label: readonly Word[], cell: readonly Word[]): number {
  const [a0, a1, b0, b1] = [label[0]?.x0 ?? 0, label.at(-1)?.x1 ?? 0, cell[0]?.x0 ?? 0, cell.at(-1)?.x1 ?? 0];
  return Math.min(Math.abs(a0 - b0), Math.abs(a1 - b1), Math.abs(a0 + a1 - b0 - b1) / 2);
}

export const nearestLabel = (labels: readonly (readonly Word[])[], cell: readonly Word[]): number => labels.reduce((best, label, index) => (apart(label, cell) < apart(labels[best] ?? [], cell) ? index : best), 0);

/** The cells under each label they stand nearest to. */
export function placedUnder(labels: readonly (readonly Word[])[], cells: readonly (readonly Word[])[]): Word[][] {
  const placed = labels.map((): Word[] => []);
  for (const cell of cells) placed[nearestLabel(labels, cell)]?.push(...cell);
  return placed;
}

/** What stands over or under each other is one cell, on however many lines it is set. */
export function stackedCells(rows: readonly Row[], gap = GAP_EM): Word[][] {
  const columns: Word[][] = [];
  for (const cell of rows.flatMap((row) => cellsOf(row, gap))) {
    const [x0, x1] = spanOf(cell);
    const over = columns.find((column) => {
      const [u0, u1] = spanOf(column);
      return Math.min(x1, u1) > Math.max(x0, u0);
    });
    if (over) over.push(...cell);
    else columns.push([...cell]);
  }
  return columns.sort((a, b) => spanOf(a)[0] - spanOf(b)[0]);
}

/**
 * What comes back word for word in other statblocks is what the book prints for all of them: rows of three cells or
 * more (the heads of its tables) and what its lines begin with before a gap (its labels).
 */
export interface Recurring { readonly rows: ReadonlySet<string>; readonly cells: ReadonlySet<string> }

export const recurringKey = (words: readonly Word[]): string => cellText(words).toLowerCase();

function opensLines(cell: readonly Word[]): boolean {
  const text = cellText(cell);
  return cell.length <= 5 && /\p{L}{2}/u.test(text) && !/\d/.test(text);
}

export function recurringIn(frames: readonly (readonly Row[])[]): Recurring {
  const least = Math.max(2, 0.3 * frames.length);
  const often = (keysOf: (rows: readonly Row[]) => string[]): Set<string> => {
    const seen = new Map<string, number>();
    for (const rows of frames) for (const key of new Set(keysOf(rows))) seen.set(key, (seen.get(key) ?? 0) + 1);
    return new Set([...seen].filter(([, count]) => count >= least).map(([key]) => key));
  };
  return {
    rows: often((rows) => rows.filter((row) => cellsOf(row, TABLE_GAP_EM).length >= 3).map((row) => recurringKey(row.words))),
    cells: often((rows) => rows.flatMap((row) => cellsOf(row).slice(0, 1)).filter(opensLines).map(recurringKey)),
  };
}
