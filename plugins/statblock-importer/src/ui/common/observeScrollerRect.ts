import type { Virtualizer } from '@tanstack/react-virtual';

export interface ScrollerRect {
  readonly width: number;
  readonly height: number;
}

/**
 * Reads a virtualizer's scroller size synchronously and watches it with `ResizeObserver.disconnect`,
 * keeping jsdom stubs without `unobserve` working while avoiding redundant full-list mounts.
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
    read();
    const win = element.ownerDocument.defaultView;
    if (!win || !('ResizeObserver' in win)) return undefined;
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
