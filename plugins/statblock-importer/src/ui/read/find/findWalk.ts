import { hitOfRow, rowIndexOfKey, rowOfHit, type FindList } from './findList';

/**
 * Where the search stands in its results: the current one, by its row's name, so it stays the same result while a book
 * still being read puts rows before it; whether it was gone to (Enter then goes on from it); and whether the list was
 * walked with the keys since the query was typed (Home and End are then the list's, not the caret's).
 */
export interface FindCursor {
  readonly key: string | null;
  readonly went: boolean;
  readonly walked: boolean;
}

/** On the first result, as a query just typed is. */
export const NO_CURSOR: FindCursor = { key: null, went: false, walked: false };

/** The name of the result at `index`, to keep the cursor on it. */
export function findKey(list: FindList, index: number): string | null {
  const row = rowOfHit(list, index);
  return row === undefined ? null : list.rows[row]?.key ?? null;
}

/** The cursor's place among the results: the first where it names none, or one no longer there. */
export function placeOfCursor(list: FindList, cursor: FindCursor): number {
  if (cursor.key === null) return 0;
  const row = rowIndexOfKey(list.rows, cursor.key);
  if (row < 0 || list.rows[row]?.kind !== 'hit') return 0;
  return hitOfRow(list, row);
}
