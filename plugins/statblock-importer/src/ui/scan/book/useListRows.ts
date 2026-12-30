import { useVirtualizer, type Virtualizer } from '@tanstack/react-virtual';
import type React from 'react';
import { observeScrollerRect } from '../../common/observeScrollerRect';

/** A row of a list in sections: the head of a section, or an item. */
export type ListRow<Item> =
  | { readonly kind: 'head'; readonly key: string; readonly size: number; readonly says: string }
  | { readonly kind: 'item'; readonly key: string; readonly size: number; readonly item: Item };

/** The height of a section's head (`_scan-list.scss`). */
export const HEAD_HEIGHT = 32;
export const ROW_GAP = 4;
const INITIAL_RECT = { width: 260, height: 600 };
const observeScroller = observeScrollerRect(INITIAL_RECT);

/** Only the rows near the scroller's view mount, so a book of hundreds of them opens and scrolls at once. */
export function useListRows<Item>(rows: readonly ListRow<Item>[], scroller: React.RefObject<HTMLDivElement | null>): Virtualizer<HTMLDivElement, Element> {
  return useVirtualizer({
    count: rows.length,
    getScrollElement: () => scroller.current,
    estimateSize: (index) => rows[index]?.size ?? HEAD_HEIGHT,
    gap: ROW_GAP,
    overscan: 2,
    initialRect: INITIAL_RECT,
    observeElementRect: observeScroller,
    getItemKey: (index) => rows[index]?.key ?? index,
  });
}
