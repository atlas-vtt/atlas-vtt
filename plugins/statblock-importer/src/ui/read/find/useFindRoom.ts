import { useLayoutEffect, type RefObject } from 'react';

/** The list's width where it has the room, and what it keeps clear of the edges of what holds the book. */
const LIST_WIDTH = 480;
const EDGE = 8;
/** What holds the book and cuts what leaves it: a box of Atlas's DM screen, or the book's shell in its panel. */
const BOUNDS = '.asi-screen-book, .asi-scan';

/**
 * Fits the list under the search's field into what holds the book, which cuts what leaves it (a panel, a box of
 * Atlas's DM screen): as wide as it has room for, moved left where it would pass the right edge, and no taller than
 * the room under the field. The measures go to `root` as custom properties, followed as either is resized.
 */
export function useFindRoom(root: RefObject<HTMLElement | null>, open: boolean): void {
  useLayoutEffect(() => {
    const element = root.current;
    const view = element?.ownerDocument.defaultView;
    const bounds = element?.closest<HTMLElement>(BOUNDS);
    if (!open || !element || !view || !bounds) return undefined;
    const fit = (): void => {
      const [field, room] = [element.getBoundingClientRect(), bounds.getBoundingClientRect()];
      if (field.width === 0 || room.width === 0) return;
      const width = Math.min(Math.max(field.width, LIST_WIDTH), room.width - 2 * EDGE);
      // Under the field's start; where that passes the edge, under its end, and never past the other edge.
      const start = field.left + width <= room.right - EDGE ? field.left : Math.max(room.left + EDGE, field.right - width);
      const shift = start - field.left;
      element.style.setProperty('--asi-find-width', `${Math.round(width)}px`);
      element.style.setProperty('--asi-find-shift', `${Math.round(shift)}px`);
      element.style.setProperty('--asi-find-room', `${Math.max(120, Math.round(room.bottom - field.bottom - 2 * EDGE))}px`);
    };
    fit();
    if (!('ResizeObserver' in view)) return undefined;
    const resized = new view.ResizeObserver(fit);
    resized.observe(element);
    resized.observe(bounds);
    return () => resized.disconnect();
  }, [root, open]);
}
