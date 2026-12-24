import { useEffect, useRef, type RefObject } from 'react';
import type { Virtualizer } from '@tanstack/react-virtual';
import { reducedMotionIn } from '../common/usePrefersReducedMotion';

/** How long after a wheel, a touch or a press in the list its scrolling is still the reader's own. */
const OWN_SCROLL_MS = 900;
/** The field a list of the side panel is searched in. */
const SEARCH_FIELD = '.asi-reader-side__search-field';

/** Whether the list is in the reader's hands: pointed at, scrolled a moment ago, or searched in its field right now. */
function inHand(list: HTMLElement, touchedAt: number): boolean {
  const active = list.ownerDocument.activeElement;
  const searching = active !== null && active.matches(SEARCH_FIELD) && list.parentElement?.contains(active) === true;
  return list.matches(':hover') || performance.now() - touchedAt < OWN_SCROLL_MS || searching;
}

/**
 * Brings the row of `key` (`null`: none) of a virtual list into view as the pages turn (`pagesKey`), where it lies
 * outside it: to the list's middle, gently, by scrolling the list alone, so neither the page nor the panel moves.
 * Never while the list is in the reader's hands. A list just opened stands on the row at once, unless it is `searched`:
 * what a search finds is read from its top. Rows opened or closed above it move it, and the list stays where it is.
 */
export function useCurrentInView(scroller: RefObject<HTMLElement | null>, rows: Virtualizer<HTMLDivElement, Element>, key: string | null, pagesKey: string, searched: boolean): void {
  const touchedAt = useRef(-Infinity);
  const opened = useRef(false);
  useEffect(() => {
    const list = scroller.current;
    if (!list) return undefined;
    const touched = (): void => {
      touchedAt.current = performance.now();
    };
    const events = ['wheel', 'touchmove', 'pointerdown'] as const;
    for (const name of events) list.addEventListener(name, touched, { passive: true });
    return () => {
      for (const name of events) list.removeEventListener(name, touched);
    };
  }, [scroller]);
  useEffect(() => {
    const list = scroller.current;
    const first = !opened.current;
    opened.current = true;
    const place = key === null ? undefined : rows.measurementsCache.find((each) => each.key === key);
    if (!list || !place || typeof list.scrollTo !== 'function') return;
    if (first ? searched : inHand(list, touchedAt.current)) return;
    if (place.start >= list.scrollTop && place.end <= list.scrollTop + list.clientHeight) return;
    const top = Math.max(0, place.start - (list.clientHeight - place.size) / 2);
    list.scrollTo({ top, behavior: first || reducedMotionIn(list) ? 'auto' : 'smooth' });
  }, [scroller, rows, key, pagesKey, searched]);
}
