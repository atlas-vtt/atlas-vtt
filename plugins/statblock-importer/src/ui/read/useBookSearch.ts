import { useEffect, useMemo, useState } from 'react';
import { foldQuery, pageHit, statblockHits, type SearchHit, type StatblockName, type TextHit } from '../../read/bookSearch';
import { MIN_TEXT_QUERY, searchPageTexts, type TextSearchEnd } from '../../read/pageTexts';
import { useBookSession, usePageCount } from '../panel/PanelContext';

/** How the search of the pages' text stands: not asked for (a short query), under way, or ended. */
export type TextStatus = 'none' | 'searching' | TextSearchEnd;

export interface BookSearchResults {
  /** Statblocks by name, then the page the query names, then matches in the pages' text. */
  readonly hits: readonly SearchHit[];
  readonly text: TextStatus;
}

/** The query is typed on for this long before the pages' text is searched. */
const TYPING_MS = 150;

interface TextResults {
  readonly query: string;
  readonly hits: readonly TextHit[];
  readonly status: TextStatus;
}

const NONE: TextResults = { query: '', hits: [], status: 'none' };

/**
 * What the book's search finds for `query`: its statblocks and the page it names at once, and the
 * pages' text as the background search reaches it. A changed query stops the search before.
 */
export function useBookSearch(query: string, statblocks: readonly StatblockName[]): BookSearchResults {
  const job = useBookSession();
  const pageCount = usePageCount();
  const [text, setText] = useState<TextResults>(NONE);
  const searched = foldQuery(query).length >= MIN_TEXT_QUERY;

  useEffect(() => {
    if (!searched) return undefined;
    const controller = new AbortController();
    const { signal } = controller;
    const timer = window.setTimeout(() => {
      setText({ query, hits: [], status: 'searching' });
      void searchPageTexts(job.texts, {
        query,
        pageCount,
        signal,
        onHits: (hits) => setText((current) => (current.query === query ? { ...current, hits: [...current.hits, ...hits] } : current)),
      }).then((end) => {
        if (!signal.aborted) setText((current) => (current.query === query ? { ...current, status: end } : current));
      });
    }, TYPING_MS);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [job, query, pageCount, searched]);

  const named = useMemo((): SearchHit[] => {
    const page = pageHit(query, pageCount);
    return [...statblockHits(statblocks, query), ...(page ? [page] : [])];
  }, [statblocks, query, pageCount]);

  const current = searched && text.query === query ? text : null;
  return {
    hits: current ? [...named, ...current.hits] : named,
    text: searched ? (current?.status ?? 'searching') : 'none',
  };
}
