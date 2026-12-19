import { useLayoutEffect, type RefObject } from 'react';

/** Room kept between a popover and the edge of the view the spread is shown in. */
const MARGIN = 8;

interface Span {
  readonly left: number;
  readonly right: number;
}

/**
 * How far, in screen pixels, a popover must move sideways to stand inside `view` with `margin` to spare: left where it
 * runs past the view's right edge, right where it then (or already) runs past the left one. Pure.
 */
export function shiftInside(popover: Span, view: Span, margin = MARGIN): number {
  const pastRight = popover.right - (view.right - margin);
  const shift = pastRight > 0 ? -pastRight : 0;
  const pastLeft = view.left + margin - (popover.left + shift);
  return pastLeft > 0 ? shift + pastLeft : shift;
}

/**
 * Keeps a popover laid on a page inside the spread's view: it stands at its text's left edge, so text near the view's
 * right edge put its buttons past the panel, where presses reached the map. The page is scaled by the zoom, so the
 * screen shift is turned back into the page's own pixels.
 */
export function useInsideView(popover: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const element = popover.current;
    const view = element?.closest('.asi-book-spread');
    if (!element || !view) return;
    element.setCssProps({ '--asi-popover-shift': '0px' });
    const box = element.getBoundingClientRect();
    const scale = element.offsetWidth > 0 ? box.width / element.offsetWidth : 1;
    const shift = shiftInside(box, view.getBoundingClientRect());
    if (shift !== 0) element.setCssProps({ '--asi-popover-shift': `${shift / scale}px` });
  });
}
