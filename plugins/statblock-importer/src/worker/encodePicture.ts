import type { RenderedImage } from '../source/pdfTypes';
import type { PictureSpec } from './protocol';

/** Maximum OffscreenCanvas surfaces kept warm between token encodes in one worker. */
const MAX_POOLED_CANVASES = 4;
/** Largest pooled canvas area (pixels) kept warm; bigger outliers are released for GC. */
const MAX_POOLED_PIXELS = 1024 * 1024;
/** High-quality WebP avoids zlib PNG overhead and cuts IPC bytes; Atlas re-encodes tokens to WebP. */
const WEBP_QUALITY = 0.92;

interface PooledCanvas {
  readonly canvas: OffscreenCanvas;
  readonly context: OffscreenCanvasRenderingContext2D;
}

const pool: PooledCanvas[] = [];

function takePooled(width: number, height: number): { readonly slot: PooledCanvas; readonly resized: boolean } | null {
  let fallback = -1;
  for (let i = pool.length - 1; i >= 0; i--) {
    const entry = pool[i]!;
    if (entry.canvas.constructor !== OffscreenCanvas) {
      pool.splice(i, 1);
      continue;
    }
    if (entry.canvas.width === width && entry.canvas.height === height) {
      pool.splice(i, 1);
      return { slot: entry, resized: false };
    }
    if (fallback < 0) fallback = i;
  }
  if (fallback < 0) return null;
  const [slot] = pool.splice(fallback, 1);
  slot!.canvas.width = width;
  slot!.canvas.height = height;
  return { slot: slot!, resized: true };
}

function acquireCanvas(width: number, height: number): { readonly slot: PooledCanvas; readonly resized: boolean } {
  const pooled = takePooled(width, height);
  if (pooled) return pooled;
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('No drawing surface for the picture.');
  return { slot: { canvas, context }, resized: true };
}

function releaseCanvas(slot: PooledCanvas): void {
  if (pool.length < MAX_POOLED_CANVASES && slot.canvas.width * slot.canvas.height <= MAX_POOLED_PIXELS) {
    pool.push(slot);
  }
}

async function encodeCanvas(canvas: OffscreenCanvas): Promise<ArrayBuffer> {
  const blob = await canvas
    .convertToBlob({ type: 'image/webp', quality: WEBP_QUALITY })
    .catch(() => canvas.convertToBlob({ type: 'image/png' }));
  return blob.arrayBuffer();
}

/**
 * Encodes a rendered PDF crop off the main thread for Atlas token import, reusing a bounded pool of
 * `OffscreenCanvas` surfaces and encoding as high-quality WebP (with PNG fallback). Pixels outside
 * `(spec.x, spec.y)` stay transparent when a ringed square reaches past its page edge.
 */
export async function encodeRenderedPicture(image: RenderedImage, spec: PictureSpec): Promise<ArrayBuffer> {
  if (typeof OffscreenCanvas === 'undefined') throw new Error('OffscreenCanvas is unavailable in the worker.');
  const { slot, resized } = acquireCanvas(spec.width, spec.height);
  try {
    const coversAll = spec.x === 0 && spec.y === 0 && image.width === spec.width && image.height === spec.height;
    if (!resized && !coversAll) slot.context.clearRect(0, 0, spec.width, spec.height);
    const pixels = new Uint8ClampedArray(image.rgba.buffer, image.rgba.byteOffset, image.rgba.byteLength);
    slot.context.putImageData(new ImageData(pixels, image.width, image.height), spec.x, spec.y);
    return await encodeCanvas(slot.canvas);
  } finally {
    releaseCanvas(slot);
  }
}
