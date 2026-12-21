import { useEffect, useState } from 'react';
import type { BitmapCache } from '../../worker/bitmapCache';
import type { PageBitmap } from '../../worker/protocol';
import { isBitmapDrawable } from '../common/BitmapCanvas';

/**
 * How long a row stays in the list before its page is drawn: a row a fling only passes over asks the worker for nothing,
 * while one the list comes to rest on is asked for within a frame or so of its settling.
 */
export const THUMB_WAIT_MS = 60;

/**
 * How long a thumbnail that already has a picture waits before asking the worker for a sharper render at a new scale,
 * so dragging the sidebar resize edge scales the existing bitmap smoothly without thrashing the worker.
 */
export const THUMB_RESIZE_WAIT_MS = 140;

interface DrawnThumb {
  readonly cache: BitmapCache | null;
  readonly key: string;
  readonly page: number;
  readonly bitmap: PageBitmap;
}

/**
 * A page's thumbnail at `scale` from `cache`: at once where it is kept, else drawn once the row has stood for a moment,
 * and no longer asked for once the row goes: a render still waiting in the worker's queue is taken out of it. While
 * resizing to a new `scale`, keeps showing the page's previous drawable bitmap until the sharper render arrives.
 */
export function useThumbnail(cache: BitmapCache | null, page: number, scale: number): PageBitmap | null {
  const key = `${page}|${scale}`;
  const [drawn, setDrawn] = useState<DrawnThumb | null>(null);
  const own = drawn?.cache === cache && drawn.key === key && isBitmapDrawable(drawn.bitmap) ? drawn.bitmap : null;
  const cached = cache?.peek(page, null, scale) ?? null;
  const exact = own ?? (cached && isBitmapDrawable(cached) ? cached : null);
  // Record cache hits in state so a subsequent sidebar resize still has the previous bitmap as a fallback.
  if (exact && (drawn?.cache !== cache || drawn.key !== key || drawn.bitmap !== exact)) {
    setDrawn({ cache, key, page, bitmap: exact });
  }
  const fallback = !exact && drawn?.cache === cache && drawn.page === page && isBitmapDrawable(drawn.bitmap) ? drawn.bitmap : null;
  useEffect(() => {
    if (!cache || exact) return undefined;
    const stop = new AbortController();
    const wait = fallback ? THUMB_RESIZE_WAIT_MS : THUMB_WAIT_MS;
    const timer = window.setTimeout(() => {
      cache.get(page, null, scale, stop.signal).then((bitmap) => {
        if (!stop.signal.aborted) setDrawn({ cache, key, page, bitmap });
      }, () => undefined);
    }, wait);
    return () => {
      window.clearTimeout(timer);
      stop.abort();
    };
  }, [cache, page, scale, key, exact, fallback]);
  return exact ?? fallback;
}
