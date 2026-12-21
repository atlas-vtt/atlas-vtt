import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { noteWords, type NoteHit } from '../../../read/noteHits';
import type { Shelf } from '../../../shelf/Shelf';
import type { ShelfHeld } from '../../../shelf/shelfTypes';

const noShelf = (): (() => void) => () => undefined;
const never = (): number => 0;

export interface ShelfNoteHits {
  /** Each book's highlights whose note or name holds the query; a book with none is left out. */
  readonly hits: ReadonlyMap<string, readonly NoteHit[]>;
  /** A book's record is still being read. */
  readonly loading: boolean;
}

/**
 * The notes on the highlights of `books` that hold `query`: each book's record is read once (`ShelfNotes`), its PDF
 * never, and a key typed compares only what is kept.
 */
export function useShelfNotes(shelf: Shelf | null, books: readonly ShelfHeld[], query: string): ShelfNoteHits {
  const notes = shelf?.notes ?? null;
  const listening = notes !== null && books.length > 0;
  const version = useSyncExternalStore(listening ? notes.subscribe : noShelf, listening ? notes.getSnapshot : never);
  useEffect(() => {
    if (notes && books.length > 0) notes.read(books.map((each) => each.book.sha256));
  }, [notes, books]);
  return useMemo(() => {
    const words = noteWords(query);
    const hits = new Map<string, readonly NoteHit[]>();
    if (notes && words.length > 0) {
      for (const { book } of books) {
        const found = notes.hits(book.sha256, words);
        if (found.length > 0) hits.set(book.sha256, found);
      }
    }
    return { hits, loading: notes?.loading ?? false };
    // `version` counts each change of what `notes` keeps.
  }, [notes, books, query, version]);
}
