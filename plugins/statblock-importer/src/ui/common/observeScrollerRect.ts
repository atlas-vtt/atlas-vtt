import type { Virtualizer } from '@tanstack/react-virtual';

export interface ScrollerRect {
  readonly width: number;
  readonly height: number;
}

/**
 * Watches a virtualizer's scroller size with `ResizeObserver.disconnect`, keeping jsdom stubs without `unobserve`
 * working. Its first size comes from the observer's first report, after the window lays the scroller out: read as it
 * mounts, it would force that layout, in a panel mounted behind a book's flight; read at once only without an observer.
 */
export function observeScrollerRect(
  fallback: ScrollerRect,
): (instance: Virtualizer<HTMLDivElement, Element>, cb: (rect: ScrollerRect) => void) => (() => void) | undefined {
  return (instance, cb) => {
    const element = instance.scrollElement;
    if (!element) return undefined;
    const read = (): void => {
      cb({ width: element.clientWidth || fallback.width, height: element.clientHeight || fallback.height });
    };
    const win = element.ownerDocument.defaultView;
    if (!win || !('ResizeObserver' in win)) {
      read();
      return undefined;
    }
    const observer = new win.ResizeObserver(read);
    observer.observe(element);
    return () => observer.disconnect();
  };
}

/**
 * A row's height as it is laid out, for a virtualizer's `measureElement`. Not its rectangle on screen: a panel that
 * flies or fades in is scaled while its rows are first measured, and a height read from the screen then would be kept
 * as the row's size, the rows lying over each other once the panel stands.
 */
export function layoutHeight(element: Element, fallback: number): number {
  const height: unknown = Reflect.get(element, 'offsetHeight');
  return typeof height === 'number' && height > 0 ? height : fallback;
}
