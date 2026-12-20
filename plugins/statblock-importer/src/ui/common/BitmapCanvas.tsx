import React, { useLayoutEffect, useRef } from 'react';
import type { Rect } from '../../geometry/rect';
import type { PageTone } from '../../read/readerTypes';
import type { PageBitmap } from '../../worker/protocol';
import { drawTonedBitmap } from './drawTonedBitmap';

/** Whether the render still holds its pixels: a bitmap the cache closed reads as 0 wide. */
export function isBitmapDrawable(bitmap: PageBitmap): boolean {
  return bitmap.bitmap ? bitmap.bitmap.width > 0 : bitmap.rgba !== null;
}

/** Draws `bitmap` into `canvas` at its own size; whether it holds the pixels now. */
export function drawBitmap(canvas: HTMLCanvasElement, bitmap: PageBitmap): boolean {
  const context = canvas.getContext('2d', { alpha: false });
  if (!context || !isBitmapDrawable(bitmap)) return false;
  if (canvas.width !== bitmap.width) canvas.width = bitmap.width;
  if (canvas.height !== bitmap.height) canvas.height = bitmap.height;
  try {
    if (bitmap.bitmap) context.drawImage(bitmap.bitmap, 0, 0);
    else if (bitmap.rgba) context.putImageData(new ImageData(new Uint8ClampedArray(bitmap.rgba), bitmap.width, bitmap.height), 0, 0);
    return true;
  } catch {
    return false;
  }
}

/**
 * Draws a render into a canvas that fills its box before first paint so cached bitmaps show without a
 * fade. A bitmap the cache closed meanwhile is not drawn, and the canvas keeps what it shows:
 * resizing a canvas clears it.
 */
export function BitmapCanvas({ bitmap, className, label, tone = 'paper', pageSize, artRects }: { bitmap: PageBitmap | null; className?: string; label?: string; tone?: PageTone; pageSize?: { readonly width: number; readonly height: number }; artRects?: readonly Rect[] }): React.JSX.Element {
  const canvas = useRef<HTMLCanvasElement>(null);
  // Drawn before the first paint, so marked drawn from the start: a mark set only once drawn would come after whatever
  // measures the new element first, and the canvas would fade in.
  const drawnAtOnce = useRef(bitmap !== null && isBitmapDrawable(bitmap));
  useLayoutEffect(() => {
    const element = canvas.current;
    if (!element || !bitmap || !isBitmapDrawable(bitmap)) return;
    const ok = tone === 'paper' ? drawBitmap(element, bitmap) : drawTonedBitmap(element, bitmap, tone, pageSize, artRects) || drawBitmap(element, bitmap);
    if (ok) element.dataset.drawn = 'true';
    else delete element.dataset.drawn;
  }, [bitmap, tone, pageSize, artRects]);
  return (
    <canvas
      ref={canvas}
      className={className}
      data-drawn={drawnAtOnce.current ? 'true' : undefined}
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
    />
  );
}
