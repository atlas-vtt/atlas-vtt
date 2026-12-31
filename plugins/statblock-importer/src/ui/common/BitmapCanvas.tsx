import React, { useLayoutEffect, useRef } from 'react';
import type { Rect } from '../../geometry/rect';
import type { PageTone } from '../../read/readerTypes';
import type { PageBitmap } from '../../worker/protocol';
import { drawTonedBitmap } from './drawTonedBitmap';

interface DrawnState {
  readonly bitmap: PageBitmap;
  readonly tone: PageTone;
  readonly width: number;
  readonly height: number;
  readonly pageW: number;
  readonly pageH: number;
  readonly artRects: readonly Rect[] | undefined;
}

/** Whether the render still holds its pixels: a bitmap the cache closed reads as 0 wide. */
export function isBitmapDrawable(bitmap: PageBitmap): boolean {
  return bitmap.bitmap ? bitmap.bitmap.width > 0 : bitmap.rgba !== null;
}

/** Draws `bitmap` into `canvas` at its own size, seen through where it is `clear`; whether it holds the pixels now. */
export function drawBitmap(canvas: HTMLCanvasElement, bitmap: PageBitmap, clear = false): boolean {
  const context = canvas.getContext('2d', { alpha: clear });
  if (!context || !isBitmapDrawable(bitmap)) return false;
  if (canvas.width !== bitmap.width) canvas.width = bitmap.width;
  if (canvas.height !== bitmap.height) canvas.height = bitmap.height;
  try {
    if (clear) context.clearRect(0, 0, canvas.width, canvas.height);
    if (bitmap.bitmap) context.drawImage(bitmap.bitmap, 0, 0);
    else if (bitmap.rgba) {
      const view = bitmap.rgba.buffer instanceof ArrayBuffer
        ? new Uint8ClampedArray(bitmap.rgba.buffer, bitmap.rgba.byteOffset, bitmap.rgba.byteLength)
        : new Uint8ClampedArray(bitmap.rgba);
      context.putImageData(new ImageData(view, bitmap.width, bitmap.height), 0, 0);
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Draws a render into a canvas that fills its box before first paint so cached bitmaps show without a
 * fade. A bitmap the cache closed meanwhile is not drawn, and the canvas keeps what it shows:
 * resizing a canvas clears it. Skips redundant repaints when the same bitmap and effective tone
 * inputs are already on screen.
 */
export const BitmapCanvas = React.memo(function BitmapCanvas({
  bitmap,
  className,
  label,
  tone = 'paper',
  pageSize,
  artRects,
  clear = false,
}: {
  bitmap: PageBitmap | null;
  className?: string;
  label?: string;
  tone?: PageTone;
  pageSize?: { readonly width: number; readonly height: number };
  artRects?: readonly Rect[];
  /** The picture may be see-through: what lies under the canvas shows there. The same for the canvas's life. */
  clear?: boolean;
}): React.JSX.Element {
  const canvas = useRef<HTMLCanvasElement>(null);
  const lastDrawn = useRef<DrawnState | null>(null);
  // Drawn before the first paint, so marked drawn from the start: a mark set only once drawn would come after whatever
  // measures the new element first, and the canvas would fade in.
  const drawnAtOnce = useRef(bitmap !== null && isBitmapDrawable(bitmap));
  const dark = tone === 'dark';
  const pageW = dark ? (pageSize?.width ?? 0) : 0;
  const pageH = dark ? (pageSize?.height ?? 0) : 0;
  const effectiveArt = dark ? artRects : undefined;
  useLayoutEffect(() => {
    const element = canvas.current;
    if (!element) return;
    if (!bitmap) {
      delete element.dataset.drawn;
      lastDrawn.current = null;
      return;
    }
    if (!isBitmapDrawable(bitmap)) return;
    const prev = lastDrawn.current;
    if (
      prev
      && prev.bitmap === bitmap
      && prev.tone === tone
      && prev.width === bitmap.width
      && prev.height === bitmap.height
      && prev.pageW === pageW
      && prev.pageH === pageH
      && prev.artRects === effectiveArt
      && element.dataset.drawn === 'true'
      && element.width === bitmap.width
      && element.height === bitmap.height
    ) {
      return;
    }
    const ok = tone === 'paper'
      ? drawBitmap(element, bitmap, clear)
      : drawTonedBitmap(element, bitmap, tone, pageW > 0 && pageH > 0 ? { width: pageW, height: pageH } : undefined, effectiveArt) || drawBitmap(element, bitmap);
    if (ok) {
      element.dataset.drawn = 'true';
      lastDrawn.current = { bitmap, tone, width: bitmap.width, height: bitmap.height, pageW, pageH, artRects: effectiveArt };
    } else {
      delete element.dataset.drawn;
      lastDrawn.current = null;
    }
  }, [bitmap, tone, pageW, pageH, effectiveArt, clear]);
  return (
    <canvas
      ref={canvas}
      className={className}
      data-drawn={drawnAtOnce.current ? 'true' : undefined}
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
    />
  );
});
