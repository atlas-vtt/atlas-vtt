import type { ContentsHit, PageTextGroup } from './searchModel';
import { MIN_SEARCH_CHARS, type ParsedQuery } from './searchQuery';
import { searchHeadings, searchPageText, sortPageGroups, type TextSearchOutput } from './searchEngine';
import type { IndexedPage } from './searchSnippets';

/**
 * Time-sliced main-thread search runner. Executes heading and page-text search in short chunks
 * (`SEARCH_SLICE_MS`, default 4 ms) yielding via `MessageChannel` between slices so even a
 * common word matching 10,000+ lines never drops a frame or blocks typing, and cancels immediately
 * when a newer query aborts `signal`.
 */

/** Main-thread budget per slice before yielding via a macrotask. */
export const SEARCH_SLICE_MS = 4;

/** Yields one macrotask without setTimeout's nested-timer clamp. */
export function yieldMainThread(): Promise<void> {
  if (typeof MessageChannel !== 'undefined') {
    return new Promise((resolve) => {
      const channel = new MessageChannel();
      channel.port1.onmessage = () => {
        channel.port1.close();
        channel.port2.close();
        resolve();
      };
      channel.port2.postMessage(null);
    });
  }
  if (typeof window !== 'undefined') {
    return new Promise((resolve) => {
      window.setTimeout(resolve, 0);
    });
  }
  return Promise.resolve();
}

/**
 * Runs heading and text search over `pages` in time-bounded slices, cancelling immediately if
 * `signal` aborts. Returns `null` when cancelled.
 */
export async function runSlicedSearch(
  pages: readonly (IndexedPage | null)[],
  query: ParsedQuery,
  contentsHits: readonly ContentsHit[],
  signal: AbortSignal,
  sliceMs = SEARCH_SLICE_MS,
  onSlice?: (durationMs: number) => void,
): Promise<TextSearchOutput | null> {
  if (signal.aborted) return null;
  if (query.charCount < MIN_SEARCH_CHARS) return { headings: [], textPages: [], textCount: 0 };

  let sliceStart = performance.now();
  const headings = searchHeadings(pages, query, contentsHits);
  if (signal.aborted) return null;

  const groups: PageTextGroup[] = [];
  let textCount = 0;
  for (let i = 0; i < pages.length; i++) {
    const elapsed = performance.now() - sliceStart;
    if (elapsed >= sliceMs) {
      onSlice?.(elapsed);
      await yieldMainThread();
      if (signal.aborted) return null;
      sliceStart = performance.now();
    }
    const page = pages[i];
    if (!page) continue;
    const group = searchPageText(page, query);
    if (group) {
      groups.push(group);
      textCount += group.count;
    }
  }
  onSlice?.(performance.now() - sliceStart);
  if (signal.aborted) return null;
  return { headings, textPages: sortPageGroups(groups), textCount };
}
