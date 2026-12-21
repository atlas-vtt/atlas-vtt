import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { pageHit, statblockHits, type StatblockName } from '../../read/bookSearch';
import { usePageNumbers } from './PageNumbersContext';
import { BookSearchIndex } from '../../read/bookSearchIndex';
import type { PageTexts } from '../../read/pageTexts';
import {
  flattenSearchHits,
  type BookSearchResult,
  type HeadingHit,
  type IndexProgress,
  type PageTextGroup,
  type SearchPhase,
} from '../../read/searchModel';
import { flattenContents, MIN_SEARCH_CHARS, parseSearchQuery, resolveAlike, searchContents } from '../../read/searchQuery';
import { runSlicedSearch } from '../../read/slicedSearch';
import type { OutlineEntry } from '../../source/pdfTypes';
import { useBookSession, usePageCount } from '../panel/PanelContext';

/** The query pauses this long after typing before heading and running-text search runs. */
const TYPING_MS = 150;
const QUERY_CACHE_MAX = 8;
const NO_OUTLINE: readonly OutlineEntry[] = [];
const IDLE_SUBSCRIBE = (): (() => void) => () => undefined;

interface IndexedSearchState {
  readonly query: string;
  readonly revision: number;
  readonly headings: readonly HeadingHit[];
  readonly textPages: readonly PageTextGroup[];
  readonly textCount: number;
  readonly alike: readonly string[];
}

const NO_WORDS: readonly string[] = [];
const NO_HEADINGS: readonly HeadingHit[] = [];
const NO_TEXT_PAGES: readonly PageTextGroup[] = [];
const EMPTY_STATE: IndexedSearchState = { query: '', revision: -1, headings: NO_HEADINGS, textPages: NO_TEXT_PAGES, textCount: 0, alike: NO_WORDS };

/** Bridges minimal test stand-ins that provide only `PageTexts` into a `BookSearchIndex`. */
function fallbackIndexFor(texts: PageTexts | undefined, pageCount: number): BookSearchIndex | null {
  if (!texts) return null;
  return new BookSearchIndex({
    sha256: 'stand-in',
    pageCount,
    mayExtract: true,
    indexPages: async (pages) => ({
      pages: await Promise.all(pages.map(async (page) => {
        const text = (await texts.text(page)).text;
        return {
          page,
          data: { height: 792, lines: text ? [{ text, size: 10, bold: false, rect: [0, 0, 100, 10] as const, block: 0 }] : [] },
        };
      })),
    }),
  });
}

function searchStatus(searched: boolean, index: IndexProgress, settled: boolean): SearchPhase {
  if (!searched) return 'idle';
  if (index.phase === 'scanned') return 'scanned';
  if (index.phase === 'restricted') return 'restricted';
  if (index.phase === 'indexing' || index.phase === 'loading') return 'indexing';
  if (index.phase === 'idle') return 'searching';
  return settled ? 'done' : 'searching';
}

/**
 * Searches the open book: starts and retains its background index as soon as the book opens for
 * reading, returns page/statblock/contents matches immediately, and runs time-sliced heading and
 * page-text search after a short typing pause (re-running as batches arrive while indexing).
 */
export function useBookSearch(query: string, statblocks: readonly StatblockName[]): BookSearchResult {
  const job = useBookSession();
  const pageCount = usePageCount();
  const fallback = useMemo(() => (job.searchIndex ? null : fallbackIndexFor(job.texts, pageCount)), [job.searchIndex, job.texts, pageCount]);
  const index = job.searchIndex ?? fallback;

  // Retain the real session index as soon as the book opens for reading; fallback test indexes activate only when searched.
  useEffect(() => (job.searchIndex ? job.searchIndex.retain() : undefined), [job.searchIndex]);
  useEffect(() => () => fallback?.dispose(), [fallback]);

  const parsed = useMemo(() => parseSearchQuery(query), [query]);
  const searched = parsed.charCount >= MIN_SEARCH_CHARS;

  // Subscribe to background indexing progress only while a query is active, so closed search bars never re-render at 16 Hz.
  const revision = useSyncExternalStore(
    searched && index ? index.subscribe : IDLE_SUBSCRIBE,
    () => (searched ? index?.revision ?? 0 : 0),
    () => 0,
  );
  const progress: IndexProgress = index ? index.getProgress() : { phase: 'idle', indexed: 0, total: pageCount, share: pageCount === 0 ? 1 : 0 };

  const [debounced, setDebounced] = useState(query);
  useEffect(() => {
    if (!searched) {
      setDebounced('');
      return undefined;
    }
    const timer = window.setTimeout(() => setDebounced(query), TYPING_MS);
    return () => window.clearTimeout(timer);
  }, [query, searched]);

  const outline = useMemo(() => flattenContents(job.document?.info?.outline ?? NO_OUTLINE), [job.document]);
  const numbers = usePageNumbers();
  const page = useMemo(() => {
    const hit = pageHit(query, numbers);
    return hit && hit.page < pageCount ? hit : null;
  }, [query, numbers, pageCount]);
  const statblockMatches = useMemo(() => statblockHits(statblocks, query), [statblocks, query]);
  const contents = useMemo(() => searchContents(outline, parsed), [outline, parsed]);

  const debouncedParsed = useMemo(() => (debounced === query ? parsed : parseSearchQuery(debounced)), [debounced, query, parsed]);
  const debouncedContents = useMemo(() => (debounced === query ? contents : searchContents(outline, debouncedParsed)), [debounced, query, contents, outline, debouncedParsed]);

  const [found, setFound] = useState<IndexedSearchState>(EMPTY_STATE);
  const cacheRef = useRef<{ index: BookSearchIndex | null; map: Map<string, IndexedSearchState> }>({ index: null, map: new Map() });
  const inFlightRef = useRef<{ query: string; index: BookSearchIndex | null; controller: AbortController | null }>({ query: '', index: null, controller: null });

  useEffect(() => {
    if (cacheRef.current.index !== index) cacheRef.current = { index, map: new Map() };
  }, [index]);

  useEffect(() => () => {
    inFlightRef.current.controller?.abort();
    inFlightRef.current.controller = null;
  }, [index, debounced]);

  useEffect(() => {
    if (!index || debouncedParsed.charCount < MIN_SEARCH_CHARS) return;
    if (index.getProgress().phase === 'idle') index.ensure();
    const phase = index.getProgress().phase;
    if (phase === 'scanned' || phase === 'restricted') {
      setFound({ query: debounced, revision, headings: [], textPages: [], textCount: 0, alike: NO_WORDS });
      return;
    }
    const cached = cacheRef.current.map.get(debounced);
    if (cached && cached.revision === revision) {
      setFound(cached);
      return;
    }
    // Avoid aborting an in-flight search for the same query when a background indexing batch arrives;
    // when the active pass finishes it re-checks `index.revision` and catches up without starving.
    if (inFlightRef.current.controller && inFlightRef.current.query === debounced && inFlightRef.current.index === index) return;

    inFlightRef.current.controller?.abort();
    const controller = new AbortController();
    inFlightRef.current = { query: debounced, index, controller };

    const runPass = (targetRevision: number): void => {
      const wanted = resolveAlike(debouncedParsed, index.vocabulary);
      const alike = wanted.alike ? [...new Set(wanted.alike.flat())] : NO_WORDS;
      void runSlicedSearch(index.indexedPages, wanted, debouncedContents, controller.signal).then((result) => {
        if (controller.signal.aborted) return;
        if (result) {
          const next: IndexedSearchState = { query: debounced, revision: targetRevision, headings: result.headings, textPages: result.textPages, textCount: result.textCount, alike };
          const map = cacheRef.current.map;
          map.delete(debounced);
          map.set(debounced, next);
          if (map.size > QUERY_CACHE_MAX) {
            const oldest = map.keys().next().value;
            if (oldest !== undefined) map.delete(oldest);
          }
          setFound(next);
        }
        const latest = index.revision;
        if (latest !== targetRevision) {
          runPass(latest);
        } else if (inFlightRef.current.controller === controller) {
          inFlightRef.current.controller = null;
        }
      });
    };
    runPass(revision);
  }, [index, debounced, debouncedParsed, debouncedContents, revision]);

  const current = searched && found.query === query ? found : null;
  const headings = current ? current.headings : NO_HEADINGS;
  const textPages = current ? current.textPages : NO_TEXT_PAGES;
  const textCount = current ? current.textCount : 0;
  const settled = current !== null && debounced === query && current.revision === revision;
  const status = searchStatus(searched, progress, settled);

  const flat = useMemo(
    () => flattenSearchHits(page, statblockMatches, contents, headings, textPages),
    [page, statblockMatches, contents, headings, textPages],
  );

  return {
    query,
    page,
    statblocks: statblockMatches,
    contents,
    headings,
    textPages,
    textCount,
    alike: current ? current.alike : NO_WORDS,
    index: progress,
    status,
    flat,
  };
}
