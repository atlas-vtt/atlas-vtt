import type React from 'react';
import { useLayoutEffect, useRef } from 'react';
import { useBookView } from './BookContext';

const kept = new WeakMap<object, Map<string, number>>();

/**
 * A list comes back scrolled as it was when it last showed, for as long as the book's view is open. `laid`: what the
 * list's height hangs on, which may be known only once the list was measured; it is scrolled again with each until then.
 */
export function useKeptScroll(scroller: React.RefObject<HTMLElement | null>, list: string, laid?: unknown): void {
  const { stage } = useBookView();
  const wanted = useRef<number | null>(null);
  useLayoutEffect(() => {
    const element = scroller.current;
    if (!element) return undefined;
    const places = kept.get(stage) ?? new Map<string, number>();
    kept.set(stage, places);
    wanted.current = places.get(list) ?? null;
    const win = element.ownerDocument.defaultView ?? window;
    // Measured by now, or shorter than it was.
    let frame = win.requestAnimationFrame(() => { frame = win.requestAnimationFrame(() => { wanted.current = null; }); });
    const keep = (): void => { if (wanted.current === null) places.set(list, element.scrollTop); };
    element.addEventListener('scroll', keep, { passive: true });
    return () => {
      win.cancelAnimationFrame(frame);
      element.removeEventListener('scroll', keep);
    };
  }, [scroller, stage, list]);
  useLayoutEffect(() => {
    if (wanted.current !== null && scroller.current) scroller.current.scrollTop = wanted.current;
  }, [scroller, laid]);
}
