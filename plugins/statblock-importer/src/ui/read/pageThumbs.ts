import type { PdfDocument } from '../../book/pdfDocument';
import { croppedPageSize, cropVisible, type CropInsets } from '../../read/pageCrop';
import { BitmapCache, bitmapKey, scaleStep, type CacheLimits } from '../../worker/bitmapCache';
import type { PageBitmap } from '../../worker/protocol';
import { isBitmapDrawable } from '../common/BitmapCanvas';
import { ThumbWarmCache, warmThumbCacheForBook } from './thumbWarmCache';

/**
 * Hot in-memory `ImageBitmap` budget for sidebar thumbnails, kept per book apart from the reader's own renders:
 * up to 120 standard-DPI or ~44 Retina thumbnails live at once; evicted thumbnails move to the compact WebP warm tier.
 */
export const THUMB_LIMITS: CacheLimits = { count: 120, bytes: 48 * 1024 * 1024 };
/** Finer than twice the CSS pixels is not seen at a thumbnail's size, and would cost each render four times more. */
const MOST_DENSITY = 2;
/** Caps thumbnail pixel width so an ultra-wide resized sidebar does not allocate multi-megabyte full-page bitmaps. */
const MAX_THUMB_PX = 640;

export type ThumbDocument = Pick<PdfDocument, 'pageThumbnail' | 'renderRevision' | 'cachedAnyPageImage'> & {
  readonly info?: { readonly sha256?: string };
};

interface HeldThumbCache {
  readonly revision: number;
  readonly cache: BitmapCache;
  readonly warm: ThumbWarmCache;
  readonly shared: boolean;
}

const caches = new WeakMap<object, HeldThumbCache>();

/** The book's thumbnails at its current render revision; `null` where its document draws none. PDF layers switched drop them. */
export function thumbCache(document: ThumbDocument): BitmapCache | null {
  if (!document.pageThumbnail) return null;
  const revision = document.renderRevision?.() ?? 0;
  const held = caches.get(document);
  if (held?.revision === revision) return held.cache;
  if (held) {
    held.cache.clear();
    if (!held.shared) held.warm.clear();
  }
  const sha256 = document.info?.sha256;
  const shared = revision === 0 && typeof sha256 === 'string' && sha256.length > 0;
  const warm = shared ? warmThumbCacheForBook(sha256) : new ThumbWarmCache();
  const cache = new BitmapCache(
    (page, _rect, scale, signal) => {
      const key = bitmapKey(page, null, scale);
      if (warm.has(key)) {
        return warm.decode(key, signal).then((fromWarm) => {
          if (fromWarm) return fromWarm;
          if (signal.aborted) return Promise.reject(new Error('Cancelled.'));
          return document.pageThumbnail?.(page, scale, signal) ?? Promise.reject(new Error('No thumbnails.'));
        });
      }
      return document.pageThumbnail?.(page, scale, signal) ?? Promise.reject(new Error('No thumbnails.'));
    },
    THUMB_LIMITS,
    undefined,
    (key, bitmap) => warm.capture(key, bitmap),
  );
  caches.set(document, { revision, cache, warm, shared });
  return cache;
}

/**
 * Immediate visual fallback for `page` while its exact thumbnail scale renders: any live cached thumbnail of `page`
 * at another scale (e.g., during sidebar resize), else any full-page render the reader already holds.
 */
export function fallbackThumbnail(document: ThumbDocument | null | undefined, cache: BitmapCache | null, page: number): PageBitmap | null {
  const otherScale = cache?.peekAny(page, null) ?? null;
  if (otherScale && isBitmapDrawable(otherScale)) return otherScale;
  const readerPage = document?.cachedAnyPageImage?.(page) ?? null;
  return readerPage && isBitmapDrawable(readerPage) ? readerPage : null;
}

/** Pixels per point a page `pageWidth` points wide, `crop` cut off, is drawn at to fill `cssWidth` at `density`. */
export function thumbScale(pageWidth: number, crop: CropInsets, cssWidth: number, density: number): number {
  const shown = Math.max(1, pageWidth * cropVisible(crop).width);
  const targetPx = Math.min(MAX_THUMB_PX, Math.max(1, cssWidth) * Math.min(MOST_DENSITY, Math.max(1, density)));
  return scaleStep(targetPx / shown);
}

/** How tall a page's thumbnail is at `width`: its own shape, the margins `crop` cuts off left out. */
export function thumbHeight(size: { readonly width: number; readonly height: number }, crop: CropInsets, width: number): number {
  const shown = croppedPageSize(size, crop);
  return shown.width > 0 && shown.height > 0 ? Math.round((width * shown.height) / shown.width) : width;
}
