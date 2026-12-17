import type * as React from 'react';
import { useLayoutEffect, useState } from 'react';
import type { AnyAsset } from '../types';

/** The narrowest an asset card gets; the grid fits as many columns as this allows. */
const CARD_MIN_WIDTH = 132;
/** A book's card is its cover alone, so it gets about a fifth more room (the skeleton grid's `_skeletons.scss` too). */
const BOOK_CARD_MIN_WIDTH = 160;

/** The narrowest a card of `type` gets in the asset grid. */
export function cardMinWidth(type: AnyAsset['type'] | undefined): number {
  return type === 'books' ? BOOK_CARD_MIN_WIDTH : CARD_MIN_WIDTH;
}

export interface GridMetrics {
  columns: number;
  gap: number;
  cardWidth: number;
}

function measureGrid(element: HTMLElement, minCardWidth: number): GridMetrics {
  const width = element.clientWidth;
  const gap = parseFloat(getComputedStyle(element).columnGap) || 0;
  const columns = Math.max(1, Math.floor((width + gap) / (minCardWidth + gap)));
  return { columns, gap, cardWidth: Math.max(0, (width - gap * (columns - 1)) / columns) };
}

function sameMetrics(a: GridMetrics, b: GridMetrics): boolean {
  return a.columns === b.columns && a.gap === b.gap && a.cardWidth === b.cardWidth;
}

/** Column count and card size of the grid, following the container's width. */
export function useGridMetrics(ref: React.RefObject<HTMLElement | null>, minCardWidth = CARD_MIN_WIDTH): GridMetrics {
  const [metrics, setMetrics] = useState<GridMetrics>({ columns: 1, gap: 0, cardWidth: minCardWidth });
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const update = (): void => {
      setMetrics((previous) => {
        const next = measureGrid(element, minCardWidth);
        return sameMetrics(previous, next) ? previous : next;
      });
    };
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref, minCardWidth]);
  return metrics;
}
