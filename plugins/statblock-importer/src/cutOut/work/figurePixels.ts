import type { Rect } from '../../geometry/rect';
import type { RenderedImage } from '../../source/pdfTypes';
import type { Mask, PageArt } from '../cutOut';

/** Small steps over a figure's pixels: straight RGBA, clear where the figure is not. Pure. */

/** The buffers of page art, each once, to hand it over between threads. */
export function pixelsOf({ bare, art, known }: PageArt): Transferable[] {
  return [...new Set([bare.rgba.buffer, known.data.buffer, ...(art ? [art.rgba.buffer] : [])])] as ArrayBuffer[];
}

/** Fainter than this a pixel shows nothing. */
const SEEN = 8;

export function maskOf({ width, height, rgba }: RenderedImage): Mask {
  const data = new Uint8Array(width * height);
  for (let at = 0, from = 3; at < data.length; at++, from += 4) data[at] = rgba[from]!;
  return { width, height, data };
}

/** The part of the image the figure fills, and by how many pixels; `null` for a clear image. */
export function boundsOf({ width, height, rgba }: RenderedImage): { readonly rect: Rect; readonly filled: number } | null {
  let [x0, y0, x1, y1, filled] = [width, height, 0, 0, 0];
  for (let y = 0, at = 3; y < height; y++) {
    for (let x = 0; x < width; x++, at += 4) {
      if (rgba[at]! < SEEN) continue;
      filled++;
      if (x < x0) x0 = x;
      if (x >= x1) x1 = x + 1;
      if (y < y0) y0 = y;
      y1 = y + 1;
    }
  }
  return filled > 0 ? { rect: [x0, y0, x1, y1], filled } : null;
}

/** `image` without what `mask` takes away; where the mask leaves it, its own alpha stands. */
export function dropped(image: RenderedImage, mask: Mask): RenderedImage {
  const rgba = image.rgba.slice();
  for (let at = 0, to = 3; at < mask.data.length; at++, to += 4) rgba[to] = Math.min(rgba[to]!, mask.data[at]!);
  return { ...image, rgba };
}

/** `under` shown wherever `over` is not solid. */
export function joined(over: RenderedImage, under: RenderedImage): RenderedImage {
  const rgba = under.rgba.slice();
  for (let at = 0; at < rgba.length; at += 4) {
    const top = over.rgba[at + 3]! / 255;
    if (top === 0) continue;
    const below = (rgba[at + 3]! / 255) * (1 - top);
    const alpha = top + below;
    for (let channel = 0; channel < 3; channel++) rgba[at + channel] = (over.rgba[at + channel]! * top + rgba[at + channel]! * below) / alpha;
    rgba[at + 3] = alpha * 255;
  }
  return { ...over, rgba };
}
