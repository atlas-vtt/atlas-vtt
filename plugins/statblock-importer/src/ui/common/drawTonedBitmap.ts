import type { Rect } from '../../geometry/rect';
import { applyPageTone } from '../../read/pageTone';
import type { PageTone } from '../../read/readerTypes';
import type { PageBitmap } from '../../worker/protocol';

interface TonedEntry {
  readonly key: string;
  readonly data: ImageData;
}

const tonedCache = new WeakMap<PageBitmap, TonedEntry>();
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
  const key = toneKey(tone, artRects);
  let entry = tonedCache.get(bitmap);
  if (!entry || entry.key !== key) {
    try {
      const src = readBitmapRgba(bitmap);
      if (!src) return false;
      const pixels = applyPageTone(src, bitmap.width, bitmap.height, tone, pageSize ?? { width: bitmap.width, height: bitmap.height }, artRects);
      entry = { key, data: new ImageData(new Uint8ClampedArray(pixels), bitmap.width, bitmap.height) };
      tonedCache.set(bitmap, entry);
    } catch {
      return false;
    }
  }
  if (canvas.width !== bitmap.width) canvas.width = bitmap.width;
  if (canvas.height !== bitmap.height) canvas.height = bitmap.height;
  context.putImageData(entry.data, 0, 0);
  return true;
}
