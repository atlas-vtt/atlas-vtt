import { useEffect, useState } from 'react';
import type { BookSearchResult } from '../../../read/searchModel';

/** How long the text found for the query before may stand in for the one just typed. */
const HELD_MS = 450;

type Found = Pick<BookSearchResult, 'headings' | 'textPages' | 'textCount'>;

const NOTHING: Found = { headings: [], textPages: [], textCount: 0 };

export interface HeldResult {
  readonly result: BookSearchResult;
  /** Whether the headings and text shown are still those of the query before. */
  readonly stale: boolean;
}

/**
 * The search's result with the last headings and text kept while the next ones are worked out: the hook gives none
 * between a key and the end of its typing pause, and a list that lost its text at every key and got it back a moment
 * later would jump under the eye. What was found for the query before stands until the new result comes, or `HELD_MS`
 * passed with nothing found (a book still being read does not say whether a search of it is through).
 */
export function useHeldText(result: BookSearchResult): HeldResult {
  const [kept, setKept] = useState<Found>(NOTHING);
  const [expired, setExpired] = useState('');
  useEffect(() => {
    const timer = window.setTimeout(() => setExpired(result.query), HELD_MS);
    return () => window.clearTimeout(timer);
  }, [result.query]);
  const empty = result.headings.length === 0 && result.textPages.length === 0;
  const waiting = empty && (result.status === 'searching' || result.status === 'indexing') && expired !== result.query;
  if (!waiting) {
    const found = empty ? NOTHING : result;
    if (kept.headings !== found.headings || kept.textPages !== found.textPages) setKept(empty ? NOTHING : { headings: result.headings, textPages: result.textPages, textCount: result.textCount });
    return { result, stale: false };
  }
  if (kept === NOTHING) return { result, stale: false };
  return { result: { ...result, ...kept }, stale: true };
}
