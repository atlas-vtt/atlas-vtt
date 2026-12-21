import { useEffect, useRef, useState } from 'react';
import type { BitmapCache } from '../../worker/bitmapCache';
import type { PageBitmap } from '../../worker/protocol';
import { isBitmapDrawable } from '../common/BitmapCanvas';
import { fallbackThumbnail, type ThumbDocument } from './pageThumbs';
import { THUMB_WAIT_MS, type ThumbScheduler } from './thumbScheduler';

export { THUMB_WAIT_MS };

/**
 * How long a thumbnail that already has a picture waits before asking the worker for a sharper render at a new scale,
 * so dragging the sidebar resize edge scales the existing bitmap smoothly without worker thrash.
 */
export const THUMB_RESIZE_WAIT_MS = 140;

export interface ThumbnailOptions {
  readonly scheduler?: ThumbScheduler | null;
  readonly top?: number;
  readonly height?: number;
  readonly document?: ThumbDocument | null;
}

interface DrawnThumb {
  readonly cache: BitmapCache | null;
  readonly key: string;
  readonly page: number;
  readonly bitmap: PageBitmap;
}

/**
 * A page's thumbnail at `scale` from `cache`: at once where cached (or using a nearby-scale / main-reader / previous
 * fallback while the exact scale renders so sidebar resize and already-viewed pages show zero blank flash), scheduled
 * visible-first through `scheduler` when provided, and cancelled immediately once the row unmounts.
 */
export function useThumbnail(cache: BitmapCache | null, page: number, scale: number, options?: ThumbnailOptions): PageBitmap | null {
  const key = `${page}|${scale}`;
  const [drawn, setDrawn] = useState<DrawnThumb | null>(null);
  const own = drawn?.cache === cache && drawn.key === key && isBitmapDrawable(drawn.bitmap) ? drawn.bitmap : null;
  const cached = cache?.peek(page, null, scale) ?? null;
  const exact = own ?? (cached && isBitmapDrawable(cached) ? cached : null);
  // Record cache hits in state so a subsequent sidebar resize still has the previous bitmap as a fallback.
  if (exact && (drawn?.cache !== cache || drawn.key !== key || drawn.bitmap !== exact)) {
    setDrawn({ cache, key, page, bitmap: exact });
  }
  const previous = !exact && drawn?.cache === cache && drawn.page === page && isBitmapDrawable(drawn.bitmap) ? drawn.bitmap : null;
  const hasPrevious = previous !== null;
  const scheduler = options?.scheduler ?? null;
  const boundsRef = useRef({ top: options?.top ?? 0, height: options?.height ?? 0 });
  boundsRef.current = { top: options?.top ?? 0, height: options?.height ?? 0 };

  useEffect(() => {
    if (!cache || exact) return undefined;
    if (scheduler) {
      return scheduler.watch({
        key,
        page,
        scale,
        top: boundsRef.current.top,
        height: boundsRef.current.height,
        getBounds: () => boundsRef.current,
        onBitmap: (bitmap) => setDrawn({ cache, key, page, bitmap }),
      });
    }
    const stop = new AbortController();
    const wait = hasPrevious ? THUMB_RESIZE_WAIT_MS : THUMB_WAIT_MS;
    const timer = window.setTimeout(() => {
      cache.get(page, null, scale, stop.signal).then((bitmap) => {
        if (!stop.signal.aborted) setDrawn({ cache, key, page, bitmap });
      }, () => undefined);
    }, wait);
    return () => {
      window.clearTimeout(timer);
      stop.abort();
    };
  }, [cache, scheduler, page, scale, key, exact, hasPrevious]);

  if (exact) return exact;
  return previous ?? fallbackThumbnail(options?.document, cache, page);
}
