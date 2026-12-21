import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { parseSearchQuery } from '../../read/searchQuery';
import type { Shelf } from '../../shelf/Shelf';
import { allShelfHits } from '../../shelf/shelfSearch';
import type { ShelfHit } from './libraryRows';

/** What one book answered to one query at one state of its index: searched again only once either changes. */
interface Whole {
  readonly query: string;
  readonly revision: number;
  readonly hits: readonly ShelfHit[];
}

const NONE: ReadonlyMap<string, readonly ShelfHit[]> = new Map();

/**
 * Every result of each book `asked` for `query`, searched in the background a stretch at a time once asked, and
 * again as a book still being read gives more pages; a book is listed once its search is through. Nothing is
 * searched while `query` is empty, as while the results shown still answer the query before.
 */
export function useWholeBooks(shelf: Shelf, query: string, asked: ReadonlySet<string>): ReadonlyMap<string, readonly ShelfHit[]> {
  const snapshot = useSyncExternalStore(shelf.subscribe, shelf.getSnapshot);
  const kept = useRef(new Map<string, Whole>());
  const [found, setFound] = useState<{ readonly query: string; readonly hits: ReadonlyMap<string, readonly ShelfHit[]> }>({ query: '', hits: NONE });

  useEffect(() => {
    if (query === '' || asked.size === 0) return undefined;
    const controller = new AbortController();
    const parsed = parseSearchQuery(query);
    const books = snapshot.books.filter((each) => asked.has(each.book.sha256));
    const show = (): void => {
      const hits = new Map<string, readonly ShelfHit[]>();
      for (const sha256 of asked) {
        const whole = kept.current.get(sha256);
        if (whole?.query === query) hits.set(sha256, whole.hits);
      }
      setFound({ query, hits });
    };
    void (async () => {
      for (const each of books) {
        const before = kept.current.get(each.book.sha256);
        const revision = each.index.revision;
        if (before?.query === query && before.revision === revision) continue;
        const hits = await allShelfHits(each, parsed, controller.signal);
        if (hits === null) return;
        kept.current.set(each.book.sha256, { query, revision, hits });
        show();
      }
      show();
    })();
    return () => controller.abort();
  }, [query, asked, snapshot]);

  return found.query === query ? found.hits : NONE;
}
