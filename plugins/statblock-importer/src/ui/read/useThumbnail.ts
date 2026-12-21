import { useEffect, useState } from 'react';
import type { BitmapCache } from '../../worker/bitmapCache';
import type { PageBitmap } from '../../worker/protocol';
import { isBitmapDrawable } from '../common/BitmapCanvas';
import { fallbackThumbnail, type ThumbDocument } from './pageThumbs';
import { THUMB_WAIT_MS, type ThumbScheduler } from './thumbScheduler';

export { THUMB_WAIT_MS };

export interface ThumbnailOptions {
  readonly scheduler?: ThumbScheduler | null;
  readonly top?: number;
  readonly height?: number;
  readonly document?: ThumbDocument | null;
}

/**
 * A page's thumbnail at `scale` from `cache`: at once where cached (or using a nearby-scale / main-reader fallback
 * while the exact scale renders so sidebar resize and already-viewed pages show zero blank flash), scheduled
 * visible-first through `scheduler` when provided, and cancelled immediately once the row unmounts.
 */
export function useThumbnail(cache: BitmapCache | null, page: number, scale: number, options?: ThumbnailOptions): PageBitmap | null {
  const key = `${page}|${scale}`;
  const [drawn, setDrawn] = useState<{ readonly key: string; readonly bitmap: PageBitmap } | null>(null);
  const own = drawn?.key === key && isBitmapDrawable(drawn.bitmap) ? drawn.bitmap : null;
  const kept = own ?? cache?.peek(page, null, scale) ?? null;
  const ready = kept !== null && isBitmapDrawable(kept);
  const scheduler = options?.scheduler ?? null;
  const top = options?.top ?? 0;
  const height = options?.height ?? 0;

  useEffect(() => {
    if (!cache || ready) return undefined;
    if (scheduler) {
      return scheduler.watch({
        key,
        page,
        scale,
        top,
        height,
        onBitmap: (bitmap) => setDrawn({ key, bitmap }),
      });
    }
    const stop = new AbortController();
    const timer = window.setTimeout(() => {
      cache.get(page, null, scale, stop.signal).then((bitmap) => {
        if (!stop.signal.aborted) setDrawn({ key, bitmap });
      }, () => undefined);
    }, THUMB_WAIT_MS);
    return () => {
      window.clearTimeout(timer);
      stop.abort();
    };
  }, [cache, scheduler, page, scale, key, ready, top, height]);

  if (ready) return kept;
  return fallbackThumbnail(options?.document, cache, page);
}
