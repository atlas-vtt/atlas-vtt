import { useCallback, useEffect, useMemo, useState } from 'react';
import type { FindMark, FindMarkHit } from './foundMark';

/**
 * How long the matches stay marked on the pages once a result was gone to, and how long they then take to fade. The
 * stylesheet's animation runs by the same two times (`$found-hold`, `$found-fade` in `_reader.scss`).
 */
export const FOUND_HOLD_MS = 2600;
export const FOUND_FADE_MS = 900;
/** The pause in typing after which the query typed is marked on the pages: each key would otherwise mark anew. */
export const TYPED_MARK_MS = 120;

const NO_WORDS: readonly string[] = [];

/** What is typed into the search: `query` is `''` while it is too short to be searched or the search is closed. */
export interface TypedQuery {
  readonly query: string;
  /** The words found in place of a typed one, for the query `alikeOf`; they come later than the query. */
  readonly alike: readonly string[];
  readonly alikeOf: string;
}

export interface FoundMarks {
  /** A result was gone to: its query's matches are marked from now, `hit` set apart; `also` are the words found in place of a typed one. */
  readonly light: (query: string, hit: FindMarkHit | null, also: readonly string[]) => void;
  /** What a result gone to marked is gone at once, and what is typed is marked again: the query changed, or the search closed. */
  readonly clear: () => void;
}

/**
 * What the search marks on the pages: what is typed, once the typing pauses, none of its matches set apart; from a
 * result gone to on, every match of the query with that one set apart, for a while, which the page fades out; then
 * nothing until the query changes. Going to another result meanwhile starts the time anew. `onMark` is told each change.
 */
export function useFoundMarks(onMark: ((mark: FindMark | null) => void) | undefined, typed: TypedQuery): FoundMarks {
  const [lit, setLit] = useState<FindMark | null>(null);
  const [spent, setSpent] = useState(false);
  const paused = usePaused(typed.query);
  const also = paused === typed.alikeOf ? typed.alike : NO_WORDS;
  const shown = useMemo((): FindMark | null => lit ?? (spent || !paused ? null : { query: paused, hit: null, also, since: null }), [lit, spent, paused, also]);
  useEffect(() => onMark?.(shown), [onMark, shown]);
  useEffect(() => {
    if (!lit || lit.since === null) return undefined;
    const timer = window.setTimeout(() => setLit(null), lit.since + FOUND_HOLD_MS + FOUND_FADE_MS - performance.now());
    return () => window.clearTimeout(timer);
  }, [lit]);
  const light = useCallback((query: string, hit: FindMarkHit | null, words: readonly string[]): void => {
    setLit({ query, hit, also: words, since: performance.now() });
    setSpent(true);
  }, []);
  const clear = useCallback((): void => {
    setLit(null);
    setSpent(false);
  }, []);
  return { light, clear };
}

/** `query` once the typing paused `TYPED_MARK_MS`; none at once, so emptied or closed, nothing is marked a moment longer. */
function usePaused(query: string): string {
  const [paused, setPaused] = useState(query);
  useEffect(() => {
    if (!query) {
      setPaused('');
      return undefined;
    }
    const timer = window.setTimeout(() => setPaused(query), TYPED_MARK_MS);
    return () => window.clearTimeout(timer);
  }, [query]);
  return query ? paused : '';
}
