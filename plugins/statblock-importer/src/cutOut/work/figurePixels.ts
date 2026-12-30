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

/** The part of the image the figure fills; `null` for a clear image. */
export function boundsOf({ width, height, rgba }: RenderedImage): Rect | null {
  let [x0, y0, x1, y1] = [width, height, 0, 0];
  for (let y = 0, at = 3; y < height; y++) {
    for (let x = 0; x < width; x++, at += 4) {
      if (rgba[at]! < SEEN) continue;
      if (x < x0) x0 = x;
      if (x >= x1) x1 = x + 1;
      if (y < y0) y0 = y;
      y1 = y + 1;
    }
  }
  return x1 > x0 ? [x0, y0, x1, y1] : null;
}

/** The share of `area` the figure fills. */
export function shareFilled({ width, height, rgba }: RenderedImage, area: Rect): number {
  const [x0, y0, x1, y1] = [Math.max(0, Math.floor(area[0])), Math.max(0, Math.floor(area[1])), Math.min(width, Math.ceil(area[2])), Math.min(height, Math.ceil(area[3]))];
  let filled = 0;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (rgba[(y * width + x) * 4 + 3]! >= SEEN) filled++;
  return filled / Math.max(1, (x1 - x0) * (y1 - y0));
}

/** A change of outline smaller than this is none. */
const SAME = 8;

/**
 * `image`, whose outline `was`, as corrected to `is`: its own edge wherever nothing changed; where it lost something, the
 * edge of `cut`, the same figure cut anew from its page; and where it gained, `cut` under it.
 */
export function corrected(image: RenderedImage, was: Mask, is: Mask, cut: RenderedImage): RenderedImage {
  const rgba = image.rgba.slice();
  let gained = false;
  for (let at = 0, to = 3; at < is.data.length; at++, to += 4) {
    const change = is.data[at]! - was.data[at]!;
    if (change < -SAME) rgba[to] = Math.min(rgba[to]!, cut.rgba[to]!);
    else if (change > SAME) gained = true;
  }
  if (!gained) return { ...image, rgba };
  const added = cut.rgba.slice();
  for (let at = 0, to = 3; at < is.data.length; at++, to += 4) if (is.data[at]! - was.data[at]! <= SAME) added[to] = 0;
  return joined({ ...image, rgba }, { ...cut, rgba: added });
}

/** `under` shown wherever `over` is not solid. */
function joined(over: RenderedImage, under: RenderedImage): RenderedImage {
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
