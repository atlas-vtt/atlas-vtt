import { useLayoutEffect, type RefObject } from 'react';
import { holdsInOneRow } from '../barRoom';

/** The bar whose open search gives way to its other controls (`_book-find.scss`); Extract's bar has its own menu for that. */
const BAR = '.asi-reader-bar';

/**
 * Marks the open search `data-crowded` where it, at its least width, and every other control of the reader's bar do not
 * hold in one row; the bar then gives it all the room but the page steps'. Decided before the open search is first
 * drawn, and again as the bar is resized.
 */
export function useCrowdedFind(root: RefObject<HTMLElement | null>, open: boolean): void {
  useLayoutEffect(() => {
    const element = root.current;
    const bar = element?.parentElement;
    const view = element?.ownerDocument.defaultView;
    if (!open || !element || !bar?.matches(BAR) || !view) return undefined;
    const decide = (): void => {
      element.removeAttribute('data-crowded');
      element.toggleAttribute('data-crowded', !holdsInOneRow(bar));
    };
    decide();
    if (!('ResizeObserver' in view)) return undefined;
    // Decided in the frame after the resize: changed inside the observer's call, the bar's height would be a change
    // the observer reports as undelivered.
    let frame = 0;
    const resized = new view.ResizeObserver(() => {
      view.cancelAnimationFrame(frame);
      frame = view.requestAnimationFrame(decide);
    });
    resized.observe(bar);
    return () => {
      resized.disconnect();
      view.cancelAnimationFrame(frame);
    };
  }, [root, open]);
}
