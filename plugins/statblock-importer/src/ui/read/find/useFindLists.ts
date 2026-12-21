import { useMemo, useSyncExternalStore } from 'react';
import type { BookSearchResult } from '../../../read/searchModel';
import type { Shelf } from '../../../shelf/Shelf';
import { booksPart, headPart, joinParts, similarPart, textPart, type FindList } from './findList';
import { useShelfSearch, type ShelfSearch } from './useShelfSearch';

const noShelf = (): (() => void) => () => undefined;
const never = (): boolean => false;

export interface FindLists {
  readonly list: FindList;
  /** Whether the search looks in all books, and the other books' answer while it does. */
  readonly all: boolean;
  readonly others: ShelfSearch;
}

/**
 * The search's one list: this book's results, then, while all books are searched, the other books that hold the
 * search. A search held to pages of this book (`held`) looks in no other. Each part is made anew only when what it
 * shows changes.
 */
export function useFindLists(result: BookSearchResult, shelf: Shelf | null, sha256: string, query: string, open: boolean, held: boolean): FindLists {
  const all = useSyncExternalStore(shelf ? shelf.onAllBooks : noShelf, shelf ? shelf.allBooks : never) && !held;
  const others = useShelfSearch(shelf, open ? query : '', open && all, sha256);
  const { page, statblocks, contents, headings, textPages } = result;
  const head = useMemo(() => headPart({ page, statblocks, contents, headings }), [page, statblocks, contents, headings]);
  const text = useMemo(() => textPart(textPages), [textPages]);
  const similar = useMemo(() => similarPart(headings, textPages), [headings, textPages]);
  const books = useMemo(() => booksPart(others.books), [others.books]);
  const list = useMemo(() => joinParts([head, text, similar, books]), [head, text, similar, books]);
  return { list, all, others };
}
