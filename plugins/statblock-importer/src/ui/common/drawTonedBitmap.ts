import type { Rect } from '../../geometry/rect';
import { applyPageTone } from '../../read/pageTone';
import type { PageTone } from '../../read/readerTypes';
import type { PageBitmap } from '../../worker/protocol';

interface TonedEntry {
  readonly key: string;
  readonly data: ImageData | null;
  source: CanvasImageSource | null;
}

const tonedCache = new WeakMap<PageBitmap, TonedEntry>();
const rawSourceCache = new WeakMap<PageBitmap, CanvasImageSource>();
let readerCanvas: OffscreenCanvas | null = null;
let readerContext: OffscreenCanvasRenderingContext2D | null = null;

function imageDataOf(rgba: Uint8ClampedArray, width: number, height: number): ImageData {
  if (rgba.buffer instanceof ArrayBuffer) {
    return new ImageData(new Uint8ClampedArray(rgba.buffer, rgba.byteOffset, rgba.byteLength), width, height);
  }
  return new ImageData(new Uint8ClampedArray(rgba), width, height);
}

function readBitmapRgba(bitmap: PageBitmap): Uint8ClampedArray | null {
  if (bitmap.rgba) return bitmap.rgba;
  if (!bitmap.bitmap || typeof OffscreenCanvas === 'undefined') return null;
  if (!readerCanvas || !readerContext) {
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) {
      canvas.width = 0;
      canvas.height = 0;
      return null;
    }
    readerCanvas = canvas;
    readerContext = context;
  }
  if (readerCanvas.width !== bitmap.width) readerCanvas.width = bitmap.width;
  if (readerCanvas.height !== bitmap.height) readerCanvas.height = bitmap.height;
  try {
    readerContext.drawImage(bitmap.bitmap, 0, 0);
    return readerContext.getImageData(0, 0, bitmap.width, bitmap.height).data;
  } finally {
    // Release the scratch backing buffer immediately so peak RGBA memory is never retained after reads.
    readerCanvas.width = 0;
    readerCanvas.height = 0;
  }
}

function toneKey(
  tone: PageTone,
  regions: readonly Rect[],
  pageSize?: { readonly width: number; readonly height: number },
): string {
  if (tone !== 'dark' || regions.length === 0) return tone;
  const dims = pageSize ? `${Math.round(pageSize.width)}x${Math.round(pageSize.height)}|` : '';
  return `${tone}|${dims}${regions.map((rect) => rect.map((value) => Math.round(value)).join(',')).join(';')}`;
}

function canvasFromImageData(data: ImageData): CanvasImageSource | null {
  if (typeof OffscreenCanvas !== 'undefined') {
    const offscreen = new OffscreenCanvas(data.width, data.height);
    const ctx = offscreen.getContext('2d', { alpha: false });
    if (!ctx || typeof ctx.putImageData !== 'function') return null;
    ctx.putImageData(data, 0, 0);
    return offscreen;
  }
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = data.width;
    canvas.height = data.height;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx || typeof ctx.putImageData !== 'function') return null;
    ctx.putImageData(data, 0, 0);
    return canvas;
  }
  return null;
}

/**
 * Pure GPU sepia tint (`R' = 22 + R * 223/255`, `G' = 20 + G * 216/255`, `B' = 16 + B * 200/255`),
 * matching `applySepiaTone` within 1/255 without a synchronous `getImageData` GPU readback.
 */
function gpuSepiaSource(bitmap: PageBitmap): OffscreenCanvas | null {
  if (bitmap.rgba || !bitmap.bitmap || bitmap.bitmap.width === 0 || typeof OffscreenCanvas === 'undefined') return null;
  try {
    const offscreen = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = offscreen.getContext('2d', { alpha: false });
    if (!ctx || typeof ctx.fillRect !== 'function') return null;
    ctx.drawImage(bitmap.bitmap, 0, 0);
    ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = 'rgb(223, 216, 200)';
    ctx.fillRect(0, 0, bitmap.width, bitmap.height);
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = 'rgb(22, 20, 16)';
    ctx.fillRect(0, 0, bitmap.width, bitmap.height);
    ctx.globalCompositeOperation = 'source-over';
    return offscreen;
  } catch {
    return null;
  }
}

function tonedEntryOf(
  bitmap: PageBitmap,
  tone: Exclude<PageTone, 'paper'>,
  pageSize?: { readonly width: number; readonly height: number },
  artRects: readonly Rect[] = [],
): TonedEntry | null {
  const key = toneKey(tone, artRects, pageSize);
  const existing = tonedCache.get(bitmap);
  if (existing && existing.key === key) return existing;
  if (tone === 'sepia') {
    const gpu = gpuSepiaSource(bitmap);
    if (gpu) {
      const entry: TonedEntry = { key, data: null, source: gpu };
      tonedCache.set(bitmap, entry);
      return entry;
    }
  }
  try {
    const src = readBitmapRgba(bitmap);
    if (!src) return null;
    const pixels = applyPageTone(src, bitmap.width, bitmap.height, tone, pageSize ?? { width: bitmap.width, height: bitmap.height }, artRects);
    const data = imageDataOf(pixels, bitmap.width, bitmap.height);
    const entry: TonedEntry = { key, data, source: null };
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
    const made = canvasFromImageData(imageDataOf(bitmap.rgba, bitmap.width, bitmap.height));
    if (made) rawSourceCache.set(bitmap, made);
    return made;
  }
  const entry = tonedEntryOf(bitmap, tone, pageSize, artRects);
  if (!entry) return bitmap.bitmap && bitmap.bitmap.width > 0 ? bitmap.bitmap : null;
  if (!entry.source && entry.data) entry.source = canvasFromImageData(entry.data);
  return entry.source;
}

/** Pre-warms `tonedCache` for `bitmap` so an upcoming page turn hits an already-toned GPU canvas with zero stall. */
export function warmTonedBitmap(
  bitmap: PageBitmap,
  tone: Exclude<PageTone, 'paper'>,
  pageSize?: { readonly width: number; readonly height: number },
  artRects: readonly Rect[] = [],
): void {
  tonedBitmapSource(bitmap, tone, pageSize, artRects);
}

/**
 * Draws `bitmap` into `canvas` with `tone` (`'sepia'` or `'dark'`) applied, caching the toned canvas/ImageData per
 * bitmap so repeated draws and turning leaf slices reuse one GPU surface. Returns `false` when the toned draw cannot
 * run so the caller can fall back to the untoned bitmap.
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
  if (!entry.source && entry.data && typeof OffscreenCanvas !== 'undefined') entry.source = canvasFromImageData(entry.data);
  if (entry.source && typeof context.drawImage === 'function') {
    context.drawImage(entry.source, 0, 0);
    return true;
  }
  if (entry.data && typeof context.putImageData === 'function') {
    context.putImageData(entry.data, 0, 0);
    return true;
  }
  return false;
}
