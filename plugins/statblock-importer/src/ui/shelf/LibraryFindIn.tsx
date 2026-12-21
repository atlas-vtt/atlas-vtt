import React, { useCallback, useMemo, useSyncExternalStore } from 'react';
import type { Covers } from '../../library/covers';
import type { BookLibrary } from '../../library/BookLibrary';
import type { PageNumbers } from '../../read/pageNumbers';
import type { Shelf } from '../../shelf/Shelf';
import type { Handover, ShelfHeld } from '../../shelf/shelfTypes';
import { LibraryFind } from './LibraryFind';

export interface LibraryFindParts {
  readonly shelf: Shelf;
  readonly library: Pick<BookLibrary, 'getSnapshot' | 'subscribe'>;
  readonly covers: Pick<Covers, 'getSnapshot' | 'subscribe' | 'src'>;
  readonly numbers: (held: ShelfHeld) => PageNumbers | null;
  /** Closes Atlas's asset manager, before a book found is opened over the view it lay over. */
  readonly closeManager: () => void;
}

/**
 * The search of the books' text for one collection of Atlas's: the library's books in it, followed, their covers as
 * they are drawn, and a book opened from a result with Atlas's asset manager closed first.
 */
export function LibraryFindIn({ parts, query, collectionId }: { parts: LibraryFindParts; query: string; collectionId: string }): React.JSX.Element {
  const { shelf, library, covers, numbers, closeManager } = parts;
  const books = useSyncExternalStore(library.subscribe, library.getSnapshot).books;
  const drawn = useSyncExternalStore(covers.subscribe, covers.getSnapshot);
  const within = useMemo(() => new Set(books.flatMap((book) => (book.collectionId === collectionId ? [book.sha256] : []))), [books, collectionId]);
  const cover = useCallback((sha256: string): string | null => (drawn.has(sha256) ? covers.src(sha256) : null), [drawn, covers]);
  const open = useCallback((sha256: string, handover: Handover): void => {
    closeManager();
    shelf.open(sha256, handover);
  }, [closeManager, shelf]);
  return <LibraryFind shelf={shelf} query={query} within={within} cover={cover} numbers={numbers} onOpen={open} />;
}
