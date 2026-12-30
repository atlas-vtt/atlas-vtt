import type React from 'react';
import { useLayoutEffect } from 'react';
import { useBookView } from './BookContext';

const kept = new WeakMap<object, Map<string, number>>();

/** A list comes back scrolled as it was when the strip last showed it, for as long as the book's view is open. */
export function useKeptScroll(scroller: React.RefObject<HTMLElement | null>, list: string): void {
  const { stage } = useBookView();
  useLayoutEffect(() => {
    const element = scroller.current;
    if (!element) return undefined;
    const places = kept.get(stage) ?? new Map<string, number>();
    kept.set(stage, places);
    element.scrollTop = places.get(list) ?? 0;
    const keep = (): void => void places.set(list, element.scrollTop);
    element.addEventListener('scroll', keep, { passive: true });
    return () => element.removeEventListener('scroll', keep);
  }, [scroller, stage, list]);
}
