import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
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
import { withAlike } from '../../read/searchNear';
import { flattenContents, MIN_SEARCH_CHARS, parseSearchQuery, searchContents } from '../../read/searchQuery';
import { runSlicedSearch } from '../../read/slicedSearch';
import type { OutlineEntry } from '../../source/pdfTypes';
import { useBookSession, usePageCount } from '../panel/PanelContext';

/** The query pauses this long after typing before heading and running-text search runs. */
const TYPING_MS = 150;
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
const EMPTY_STATE: IndexedSearchState = { query: '', revision: -1, headings: [], textPages: [], textCount: 0, alike: NO_WORDS };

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

  const revision = useSyncExternalStore(
    index ? index.subscribe : IDLE_SUBSCRIBE,
    () => index?.revision ?? 0,
    () => 0,
  );
  const progress: IndexProgress = index ? index.getProgress() : { phase: 'idle', indexed: 0, total: pageCount, share: pageCount === 0 ? 1 : 0 };

  const parsed = useMemo(() => parseSearchQuery(query), [query]);
  const searched = parsed.charCount >= MIN_SEARCH_CHARS;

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

  const debouncedParsed = useMemo(() => parseSearchQuery(debounced), [debounced]);
  const debouncedContents = useMemo(() => searchContents(outline, debouncedParsed), [outline, debouncedParsed]);

  const [found, setFound] = useState<IndexedSearchState>(EMPTY_STATE);

  useEffect(() => {
    if (!index || debouncedParsed.charCount < MIN_SEARCH_CHARS) return undefined;
    if (index.getProgress().phase === 'idle') index.ensure();
    const phase = index.getProgress().phase;
    if (phase === 'scanned' || phase === 'restricted') {
      setFound({ query: debounced, revision, headings: [], textPages: [], textCount: 0, alike: NO_WORDS });
      return undefined;
    }
    const controller = new AbortController();
    // A typed word the book does not hold is looked for as the book's words one letter off it too.
    const wanted = withAlike(debouncedParsed, index.vocabulary);
    const alike = wanted.alike ? [...new Set(wanted.alike.flat())] : NO_WORDS;
    void runSlicedSearch(index.indexedPages, wanted, debouncedContents, controller.signal).then((result) => {
      if (result && !controller.signal.aborted) {
        setFound({ query: debounced, revision, headings: result.headings, textPages: result.textPages, textCount: result.textCount, alike });
      }
    });
    return () => controller.abort();
  }, [index, debounced, debouncedParsed, debouncedContents, revision]);

  const current = searched && found.query === query ? found : null;
  const headings = current ? current.headings : [];
  const textPages = current ? current.textPages : [];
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
