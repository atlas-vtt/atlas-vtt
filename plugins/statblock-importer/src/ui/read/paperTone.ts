import type { PageBitmap } from '../../worker/protocol';

/** The margin's share of the page's width and height, from its top left corner, where the paper is read. */
const MARGIN = 0.03;
/** Paper whose tone cannot be read from any page. */
export const PLAIN_PAPER = 'rgb(255, 255, 255)';

const toneCache = new WeakMap<PageBitmap, string>();
let sampler: OffscreenCanvasRenderingContext2D | null | undefined;

/**
 * The colour of a page's paper, read from its top left margin as one averaged pixel, so the back of a leaf is the
 * page's own paper; white where it cannot be read. Cached per bitmap to avoid repeated GPU readbacks.
 */
export function paperTone(bitmap: PageBitmap): string {
  const cached = toneCache.get(bitmap);
  if (cached !== undefined) return cached;
  const tone = sampleTone(bitmap);
  toneCache.set(bitmap, tone);
  return tone;
}

function sampleTone(bitmap: PageBitmap): string {
  const x = Math.floor(bitmap.width * MARGIN);
  const y = Math.floor(bitmap.height * MARGIN);
  const size = Math.max(1, Math.floor(Math.min(bitmap.width, bitmap.height) * MARGIN));
  try {
    if (bitmap.rgba) {
      const at = (y * bitmap.width + x) * 4;
      return rgb(bitmap.rgba[at] ?? 255, bitmap.rgba[at + 1] ?? 255, bitmap.rgba[at + 2] ?? 255);
    }
    if (!bitmap.bitmap) return PLAIN_PAPER;
    sampler ??= new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true });
    if (!sampler) return PLAIN_PAPER;
    sampler.drawImage(bitmap.bitmap, x, y, size, size, 0, 0, 1, 1);
    const [red = 255, green = 255, blue = 255] = sampler.getImageData(0, 0, 1, 1).data;
    return rgb(red, green, blue);
  } catch {
    return PLAIN_PAPER;
  }
}

function rgb(red: number, green: number, blue: number): string {
  return `rgb(${red}, ${green}, ${blue})`;
}
