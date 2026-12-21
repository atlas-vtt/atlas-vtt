import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { MIN_SEARCH_CHARS, parseSearchQuery } from '../../../read/searchQuery';
import type { Shelf } from '../../../shelf/Shelf';
import { withNoteHits } from '../../../shelf/shelfNotes';
import { searchShelfBook, shelfOrder, Slices, type ShelfBookResult } from '../../../shelf/shelfSearch';
import type { ShelfHeld, ShelfSnapshot } from '../../../shelf/shelfTypes';
import { useShelfNotes } from './useShelfNotes';

/** The pause after a key before all books are searched: short, as most of the search of a book is counting. */
const TYPING_MS = 90;
/** Books answered within this time of each other are shown at once. */
const SHOW_EVERY_MS = 32;
/** Recent cross-book queries kept in memory while search stays open, so backspacing returns immediately. */
const SHELF_QUERY_CACHE_MAX = 12;

const NO_BOOKS: readonly ShelfBookResult[] = [];
const NO_HELD: readonly ShelfHeld[] = [];
const NO_SHELF: ShelfSnapshot = { revision: 0, books: [], reading: 0, loading: 0, scanned: 0 };
const noShelf = (): (() => void) => () => undefined;
const emptyShelf = (): ShelfSnapshot => NO_SHELF;

export interface ShelfSearch {
  /** The books that hold the search, the leading first, each with its notes that hold it and its best few results. */
  readonly books: readonly ShelfBookResult[];
  /** Books whose text is still being read. */
  readonly reading: number;
  /** Books found scanned, with no text, as they were read for this search. */
  readonly scanned: number;
  /** Every book has been searched for the query as it stands, as far as it is read; none is still coming into memory. */
  readonly settled: boolean;
  /** `books` still answer the query before. */
  readonly stale: boolean;
}

const IDLE: ShelfSearch = { books: NO_BOOKS, reading: 0, scanned: 0, settled: true, stale: false };

/** What one book answered to one query at one state of its index: asked again only once either changes. */
interface Answer {
  readonly revision: number;
  readonly result: ShelfBookResult | null;
}

/** The books of `snapshot` being read now, of those `within` alone where it is given. */
function readingOf(snapshot: ShelfSnapshot, within: ReadonlySet<string> | null): number {
  if (within === null) return snapshot.reading;
  return snapshot.books.filter((each) => within.has(each.book.sha256) && each.index.getProgress().phase === 'indexing').length;
}

/**
 * Searches all the library's books but `except`, or those `within` alone where it is given, for `query`, while `on`:
 * the shelf's indexes are held for as long, each book is searched once per query and per state of its index, a
 * stretch at a time, and the books are told as they answer. A book that is still being read is searched again as
 * more of it is read. The notes on the books' highlights are searched for the query the books answered, so a book's
 * notes and its text stand in the list together.
 */
export function useShelfSearch(shelf: Shelf | null, query: string, on: boolean, except: string | null, within: ReadonlySet<string> | null = null): ShelfSearch {
  const active = on && shelf !== null;
  useEffect(() => (active ? shelf.hold() : undefined), [active, shelf]);
  const snapshot = useSyncExternalStore(active ? shelf.subscribe : noShelf, active ? shelf.getSnapshot : emptyShelf);
  const parsedQuery = useMemo(() => (active ? parseSearchQuery(query) : null), [active, query]);
  const searched = active && (parsedQuery?.charCount ?? 0) >= MIN_SEARCH_CHARS;
  const [typed, setTyped] = useState('');
  useEffect(() => {
    if (!searched) {
      setTyped('');
      return undefined;
    }
    const timer = window.setTimeout(() => setTyped(query), TYPING_MS);
    return () => window.clearTimeout(timer);
  }, [query, searched]);
  const answers = useRef(new Map<string, Map<string, Answer>>());
  const [found, setFound] = useState<{ readonly query: string; readonly revision: number; readonly books: readonly ShelfBookResult[] }>({ query: '', revision: -1, books: NO_BOOKS });
  const searchedBooks = useMemo(() => (active ? snapshot.books.filter((each) => each.book.sha256 !== except && (within === null || within.has(each.book.sha256))) : NO_HELD), [active, snapshot, except, within]);
  const noted = useShelfNotes(shelf, searchedBooks, searched ? found.query : '');

  useEffect(() => {
    if (!active) answers.current.clear();
    if (!active || typed === '') return undefined;
    const cache = answers.current;
    let kept = cache.get(typed);
    if (kept) {
      cache.delete(typed);
      cache.set(typed, kept);
    } else {
      kept = new Map<string, Answer>();
      cache.set(typed, kept);
      if (cache.size > SHELF_QUERY_CACHE_MAX) {
        const oldest = cache.keys().next().value;
        if (oldest !== undefined) cache.delete(oldest);
      }
    }
    const books = searchedBooks;
    const show = (revision: number): void => {
      const listed = books.flatMap((each) => {
        const answer = kept.get(each.book.sha256);
        return answer?.result ? [answer.result] : [];
      });
      setFound({ query: typed, revision, books: listed.sort(shelfOrder) });
    };
    const allCached = books.every((each) => kept.get(each.book.sha256)?.revision === each.index.revision);
    if (allCached) {
      show(snapshot.revision);
      return undefined;
    }
    const controller = new AbortController();
    const parsed = parseSearchQuery(typed);
    void (async () => {
      const slices = new Slices(controller.signal);
      // The first book that answers is shown at once, the others as they come.
      let shown = -Infinity;
      for (const each of books) {
        const before = kept.get(each.book.sha256);
        const revision = each.index.revision;
        if (before?.revision === revision) continue;
        const result = await searchShelfBook(each, parsed, slices);
        if (result === 'stopped') return;
        kept.set(each.book.sha256, { revision, result });
        if (performance.now() - shown >= SHOW_EVERY_MS) {
          show(-1);
          shown = performance.now();
        }
      }
      if (!controller.signal.aborted) show(snapshot.revision);
    })();
    return () => controller.abort();
  }, [active, typed, snapshot, searchedBooks]);

  return useMemo(() => {
    const reading = readingOf(snapshot, within);
    if (!searched) return active ? { ...IDLE, reading, scanned: snapshot.scanned } : IDLE;
    const current = found.query === query;
    const inText = within === null ? found.books : found.books.filter((each) => within.has(each.sha256));
    // What the books answered to the query before stands until they answer this one: the list keeps its shape as keys are typed.
    const books = noted.hits.size === 0 ? inText : withNoteHits(inText, noted.hits, new Map(searchedBooks.map(({ book }) => [book.sha256, book.title]))).sort(shelfOrder);
    return {
      books,
      reading,
      scanned: snapshot.scanned,
      settled: current && typed === query && found.revision === snapshot.revision && snapshot.loading === 0 && !noted.loading,
      stale: !current && books.length > 0,
    };
  }, [active, searched, found, query, typed, snapshot, within, searchedBooks, noted]);
}
