import { useCallback, useEffect, useState } from 'react';
import type { FindMark, FindMarkHit } from './foundMark';

/**
 * How long the matches stay marked on the pages once a result was gone to, and how long they then take to fade. The
 * stylesheet's animation runs by the same two times (`$found-hold`, `$found-fade` in `_reader.scss`).
 */
export const FOUND_HOLD_MS = 2600;
export const FOUND_FADE_MS = 900;

export interface FoundMarks {
  /** A result was gone to: its query's matches are marked from now, `hit` set apart; `also` are the words found in place of a typed one. */
  readonly light: (query: string, hit: FindMarkHit | null, also: readonly string[]) => void;
  /** Nothing is marked any more, at once: the query changed, or the search closed. */
  readonly clear: () => void;
}

/**
 * What the search marks on the pages: nothing, until a result is gone to; then every match of the query for a while,
 * which the page fades out, and nothing again once that time is over. Going to another result meanwhile starts the
 * time anew. `onMark` is told each change.
 */
export function useFoundMarks(onMark: ((mark: FindMark | null) => void) | undefined): FoundMarks {
  const [lit, setLit] = useState<FindMark | null>(null);
  useEffect(() => onMark?.(lit), [onMark, lit]);
  useEffect(() => {
    if (!lit) return undefined;
    const timer = window.setTimeout(() => setLit(null), lit.since + FOUND_HOLD_MS + FOUND_FADE_MS - performance.now());
    return () => window.clearTimeout(timer);
  }, [lit]);
  const light = useCallback((query: string, hit: FindMarkHit | null, also: readonly string[]): void => setLit({ query, hit, also, since: performance.now() }), []);
  const clear = useCallback((): void => setLit(null), []);
  return { light, clear };
}
