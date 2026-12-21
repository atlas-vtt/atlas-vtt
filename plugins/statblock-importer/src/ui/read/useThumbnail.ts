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
 * A page's thumbnail at `scale` from `cache`: at once where it is kept, else drawn once the row has stood for a moment,
 * and no longer asked for once the row goes: a render still waiting in the worker's queue is taken out of it.
 */
export function useThumbnail(cache: BitmapCache | null, page: number, scale: number): PageBitmap | null {
  const key = `${page}|${scale}`;
  const [drawn, setDrawn] = useState<{ readonly key: string; readonly bitmap: PageBitmap } | null>(null);
  const own = drawn?.key === key && isBitmapDrawable(drawn.bitmap) ? drawn.bitmap : null;
  const kept = own ?? cache?.peek(page, null, scale) ?? null;
  const ready = kept !== null && isBitmapDrawable(kept);
  useEffect(() => {
    if (!cache || ready) return undefined;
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
  }, [cache, page, scale, key, ready]);
  return ready ? kept : null;
}
