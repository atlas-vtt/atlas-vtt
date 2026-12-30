import type React from 'react';
import { useLayoutEffect, useState } from 'react';

/** The least room a token's cell takes across: the token, and a name of two short words under it. */
const CELL_MIN = 104;
const LEAST = 2;
const FIRST = 3;

/** As many cells across as fit in `width`, two at least. Pure. */
export const columnsIn = (width: number): number => Math.max(LEAST, Math.floor(width / CELL_MIN));

/** How many cells stand beside each other in `track`, as wide as it is now. */
export function useColumns(track: React.RefObject<HTMLElement | null>): number {
  const [columns, setColumns] = useState(FIRST);
  useLayoutEffect(() => {
    const element = track.current;
    const Observer = (element?.ownerDocument.defaultView)?.ResizeObserver;
    if (!element || !Observer) return undefined;
    const measure = (): void => {
      if (element.clientWidth > 0) setColumns(columnsIn(element.clientWidth));
    };
    measure();
    const observer = new Observer(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [track]);
  return columns;
}
