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

/** Sets the most room the popover may take in the spread's view, and the shift and lift that keep it inside, as it now lies. */
function placeInside(element: HTMLElement, view: Element): void {
  element.setCssProps({
    '--asi-popover-shift': '0px',
    '--asi-popover-lift': '0px',
    '--asi-popover-room-x': `${view.clientWidth - 2 * MARGIN}px`,
    '--asi-popover-room-y': `${view.clientHeight - 2 * MARGIN}px`,
  });
  const box = element.getBoundingClientRect();
  const bounds = view.getBoundingClientRect();
  const scale = element.offsetWidth > 0 ? box.width / element.offsetWidth : 1;
  const shift = shiftInside(box, bounds);
  const lift = shiftInside({ left: box.top, right: box.bottom }, { left: bounds.top, right: bounds.bottom });
  if (shift !== 0) element.setCssProps({ '--asi-popover-shift': `${shift / scale}px` });
  if (lift !== 0) element.setCssProps({ '--asi-popover-lift': `${lift / scale}px` });
}

/**
 * Keeps a popover laid on a page inside the spread's view: it stands at its text's left edge, so text near the view's
 * right edge put its buttons past the panel, where presses reached the map; and a popover grown by a note near the
 * view's foot rises to stay in it. It is placed again on each render and whenever it or the view changes size, as a
 * note's text drawn after it shows or a panel resized. The page is scaled by the zoom, so the screen shifts are turned
 * back into the page's own pixels; the page itself never moves.
 */
export function useInsideView(popover: RefObject<HTMLElement | null>, active = true): void {
  useLayoutEffect(() => {
    if (!active) return;
    const element = popover.current;
    const view = element?.closest('.asi-book-spread');
    if (element && view) placeInside(element, view);
  });
  useLayoutEffect(() => {
    if (!active) return undefined;
    const element = popover.current;
    const view = element?.closest('.asi-book-spread');
    const Watch = element?.ownerDocument.defaultView?.ResizeObserver;
    if (!element || !view || typeof Watch !== 'function') return undefined;
    const watch = new Watch(() => placeInside(element, view));
    watch.observe(element);
    watch.observe(view);
    return () => watch.disconnect();
  }, [popover, active]);
}
