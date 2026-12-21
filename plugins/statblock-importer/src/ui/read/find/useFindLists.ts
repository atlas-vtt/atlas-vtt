import { useMemo, useSyncExternalStore } from 'react';
import type { NoteHit } from '../../../read/noteHits';
import type { BookSearchResult } from '../../../read/searchModel';
import type { Shelf } from '../../../shelf/Shelf';
import { booksPart, headPart, joinParts, notePart, similarPart, textPart, type FindList } from './findList';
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
 * The search's one list: this book's results (the rows over the text, the user's `notes` on its highlights, the text), then, while all books are searched, the other books that hold the
 * search. A search held to pages of this book (`held`) looks in no other. Each part is made anew only when what it
 * shows changes.
 */
export function useFindLists(result: BookSearchResult, notes: readonly NoteHit[], shelf: Shelf | null, sha256: string, query: string, open: boolean, held: boolean): FindLists {
  const all = useSyncExternalStore(shelf ? shelf.onAllBooks : noShelf, shelf ? shelf.allBooks : never) && !held;
  const others = useShelfSearch(shelf, open ? query : '', open && all, sha256);
  const { page, statblocks, contents, headings, textPages } = result;
  const head = useMemo(() => headPart({ page, statblocks, contents, headings }), [page, statblocks, contents, headings]);
  const noted = useMemo(() => notePart(notes), [notes]);
  const text = useMemo(() => textPart(textPages), [textPages]);
  const similar = useMemo(() => similarPart(headings, textPages), [headings, textPages]);
  const books = useMemo(() => booksPart(others.books), [others.books]);
  const list = useMemo(() => joinParts([head, noted, text, similar, books]), [head, noted, text, similar, books]);
  return { list, all, others };
}
