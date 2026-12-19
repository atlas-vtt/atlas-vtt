import { useLayoutEffect, useState, type RefObject } from 'react';
import { NARROW_PX } from '../panel/usePanelLayout';

/**
 * How many pixels the book's floating panel lacks to show two pages (`NARROW_PX`), followed as it is resized: 0 where it
 * lacks none, and where the book stands in no floating panel (Atlas's DM screen and a full panel keep their own rule).
 */
export function useTwoPagesShortfall(anchor: RefObject<HTMLElement | null>): number {
  const [shortfall, setShortfall] = useState(0);
  useLayoutEffect(() => {
    const shell = anchor.current?.closest<HTMLElement>('.asi-book-shell');
    if (!shell) return undefined;
    const read = (): void => setShortfall(shell.hasAttribute('data-narrow') ? Math.max(0, NARROW_PX - shell.clientWidth) : 0);
    read();
    const view = shell.ownerDocument.defaultView;
    const resized = view && typeof view.ResizeObserver === 'function' ? new view.ResizeObserver(read) : null;
    resized?.observe(shell);
    const marked = view ? new view.MutationObserver(read) : null;
    marked?.observe(shell, { attributes: true, attributeFilter: ['data-narrow'] });
    return () => {
      resized?.disconnect();
      marked?.disconnect();
    };
  }, [anchor]);
  return shortfall;
}
