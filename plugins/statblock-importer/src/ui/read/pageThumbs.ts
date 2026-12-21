import type { PdfDocument } from '../../book/pdfDocument';
import { croppedPageSize, cropVisible, type CropInsets } from '../../read/pageCrop';
import { BitmapCache, scaleStep, type CacheLimits } from '../../worker/bitmapCache';

/**
 * The side panel's page thumbnails, kept per book apart from the pages' own renders, so neither evicts the other: about
 * thirty at a high-density sidebar's width, some screens of the list either way, least recently shown out.
 */
export const THUMB_LIMITS: CacheLimits = { count: 48, bytes: 32 * 1024 * 1024 };
/** Finer than twice the CSS pixels is not seen at a thumbnail's size, and would cost each render four times more. */
const MOST_DENSITY = 2;

type ThumbDocument = Pick<PdfDocument, 'pageThumbnail' | 'renderRevision'>;

const caches = new WeakMap<object, { readonly revision: number; readonly cache: BitmapCache }>();

/** The book's thumbnails at its current render revision; `null` where its document draws none. PDF layers switched drop them. */
export function thumbCache(document: ThumbDocument): BitmapCache | null {
  if (!document.pageThumbnail) return null;
  const revision = document.renderRevision?.() ?? 0;
  const held = caches.get(document);
  if (held?.revision === revision) return held.cache;
  held?.cache.clear();
  const cache = new BitmapCache((page, _rect, scale, signal) => document.pageThumbnail?.(page, scale, signal) ?? Promise.reject(new Error('No thumbnails.')), THUMB_LIMITS);
  caches.set(document, { revision, cache });
  return cache;
}

/** Pixels per point a page `pageWidth` points wide, `crop` cut off, is drawn at to fill `cssWidth` at `density`. */
export function thumbScale(pageWidth: number, crop: CropInsets, cssWidth: number, density: number): number {
  const shown = Math.max(1, pageWidth * cropVisible(crop).width);
  return scaleStep((Math.max(1, cssWidth) * Math.min(MOST_DENSITY, Math.max(1, density))) / shown);
}

/** How tall a page's thumbnail is at `width`: its own shape, the margins `crop` cuts off left out. */
export function thumbHeight(size: { readonly width: number; readonly height: number }, crop: CropInsets, width: number): number {
  const shown = croppedPageSize(size, crop);
  return shown.width > 0 && shown.height > 0 ? Math.round((width * shown.height) / shown.width) : width;
}
