import type { Rect } from '../../geometry/rect';
import { applyPageTone } from '../../read/pageTone';
import type { PageTone } from '../../read/readerTypes';
import type { PageBitmap } from '../../worker/protocol';

interface TonedEntry {
  readonly key: string;
  readonly data: ImageData;
  source: CanvasImageSource | null;
}

const tonedCache = new WeakMap<PageBitmap, TonedEntry>();
const rawSourceCache = new WeakMap<PageBitmap, CanvasImageSource>();
let readerCanvas: OffscreenCanvas | null = null;
let readerContext: OffscreenCanvasRenderingContext2D | null = null;

function readBitmapRgba(bitmap: PageBitmap): Uint8ClampedArray | null {
  if (bitmap.rgba) return bitmap.rgba;
  if (!bitmap.bitmap || typeof OffscreenCanvas === 'undefined') return null;
  if (!readerCanvas || !readerContext) {
    readerCanvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    readerContext = readerCanvas.getContext('2d', { willReadFrequently: true });
  }
  if (!readerContext || !readerCanvas) return null;
  if (readerCanvas.width !== bitmap.width) readerCanvas.width = bitmap.width;
  if (readerCanvas.height !== bitmap.height) readerCanvas.height = bitmap.height;
  readerContext.drawImage(bitmap.bitmap, 0, 0);
  return readerContext.getImageData(0, 0, bitmap.width, bitmap.height).data;
}

function toneKey(tone: PageTone, regions: readonly Rect[]): string {
  if (tone !== 'dark' || regions.length === 0) return tone;
  return `${tone}|${regions.map((rect) => rect.map((value) => Math.round(value)).join(',')).join(';')}`;
}

function canvasFromImageData(data: ImageData): CanvasImageSource | null {
  if (typeof OffscreenCanvas !== 'undefined') {
    const offscreen = new OffscreenCanvas(data.width, data.height);
    const ctx = offscreen.getContext('2d', { alpha: false });
    if (!ctx) return null;
    ctx.putImageData(data, 0, 0);
    return offscreen;
  }
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = data.width;
    canvas.height = data.height;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return null;
    ctx.putImageData(data, 0, 0);
    return canvas;
  }
  return null;
}

function tonedEntryOf(
  bitmap: PageBitmap,
  tone: Exclude<PageTone, 'paper'>,
  pageSize?: { readonly width: number; readonly height: number },
  artRects: readonly Rect[] = [],
): TonedEntry | null {
  const key = toneKey(tone, artRects);
  const existing = tonedCache.get(bitmap);
  if (existing && existing.key === key) return existing;
  try {
    const src = readBitmapRgba(bitmap);
    if (!src) return null;
    const pixels = applyPageTone(src, bitmap.width, bitmap.height, tone, pageSize ?? { width: bitmap.width, height: bitmap.height }, artRects);
    const entry: TonedEntry = { key, data: new ImageData(new Uint8ClampedArray(pixels), bitmap.width, bitmap.height), source: null };
    tonedCache.set(bitmap, entry);
    return entry;
  } catch {
    return null;
  }
}

/**
 * Returns a cached `CanvasImageSource` for `bitmap` with `tone` applied (or the raw bitmap when `tone === 'paper'`),
 * suitable for fast repeated `drawImage` slicing on turning leaf strips without re-running pixel transforms.
 */
export function tonedBitmapSource(
  bitmap: PageBitmap,
  tone: PageTone = 'paper',
  pageSize?: { readonly width: number; readonly height: number },
  artRects: readonly Rect[] = [],
): CanvasImageSource | null {
  if (tone === 'paper') {
    if (bitmap.bitmap && bitmap.bitmap.width > 0) return bitmap.bitmap;
    if (!bitmap.rgba || typeof ImageData === 'undefined') return null;
    const cached = rawSourceCache.get(bitmap);
    if (cached) return cached;
    const made = canvasFromImageData(new ImageData(new Uint8ClampedArray(bitmap.rgba), bitmap.width, bitmap.height));
    if (made) rawSourceCache.set(bitmap, made);
    return made;
  }
  const entry = tonedEntryOf(bitmap, tone, pageSize, artRects);
  if (!entry) return bitmap.bitmap && bitmap.bitmap.width > 0 ? bitmap.bitmap : null;
  entry.source ??= canvasFromImageData(entry.data);
  return entry.source;
}

/**
 * Draws `bitmap` into `canvas` with `tone` (`'sepia'` or `'dark'`) applied, caching the toned `ImageData` per
 * bitmap. Returns `false` when the toned draw cannot run so the caller can fall back to the untoned bitmap.
 */
export function drawTonedBitmap(
  canvas: HTMLCanvasElement,
  bitmap: PageBitmap,
  tone: Exclude<PageTone, 'paper'>,
  pageSize?: { readonly width: number; readonly height: number },
  artRects: readonly Rect[] = [],
): boolean {
  const context = canvas.getContext('2d', { alpha: false });
  if (!context) return false;
  const entry = tonedEntryOf(bitmap, tone, pageSize, artRects);
  if (!entry) return false;
  if (canvas.width !== bitmap.width) canvas.width = bitmap.width;
  if (canvas.height !== bitmap.height) canvas.height = bitmap.height;
  context.putImageData(entry.data, 0, 0);
  return true;
}
