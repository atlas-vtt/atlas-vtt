import { applyPageTone } from '../../read/pageTone';
import type { PageTone } from '../../read/readerTypes';
import type { PageBitmap } from '../../worker/protocol';

/** The margin's share of the page's width and height, from its top left corner, where the paper is read. */
const MARGIN = 0.03;
/** Paper whose tone cannot be read from any page. */
export const PLAIN_PAPER = 'rgb(255, 255, 255)';
const SEPIA_PAPER = 'rgb(245, 236, 216)';
const DARK_PAPER = 'rgb(29, 29, 29)';

type RgbTuple = readonly [number, number, number];

const rawCache = new WeakMap<PageBitmap, RgbTuple>();
let sampler: OffscreenCanvasRenderingContext2D | null | undefined;

/** Default plain paper colour for `tone` when no rendered page bitmap is available to sample. */
export function plainPaper(tone: PageTone = 'paper'): string {
  if (tone === 'sepia') return SEPIA_PAPER;
  if (tone === 'dark') return DARK_PAPER;
  return PLAIN_PAPER;
}

/**
 * The colour of a page's paper, read from its top left margin as one averaged pixel and transformed by `tone`
 * so turning-leaf backs and paper sheets match Dark and Sepia pages with no white flash. Cached per bitmap.
 */
export function paperTone(bitmap: PageBitmap, tone: PageTone = 'paper'): string {
  let base = rawCache.get(bitmap);
  if (!base) {
    base = sampleRaw(bitmap);
    rawCache.set(bitmap, base);
  }
  if (tone === 'paper') return rgb(base[0], base[1], base[2]);
  const toned = applyPageTone(new Uint8ClampedArray([base[0], base[1], base[2], 255]), 1, 1, tone);
  return rgb(toned[0] ?? base[0], toned[1] ?? base[1], toned[2] ?? base[2]);
}

function sampleRaw(bitmap: PageBitmap): RgbTuple {
  const x = Math.floor(bitmap.width * MARGIN);
  const y = Math.floor(bitmap.height * MARGIN);
  const size = Math.max(1, Math.floor(Math.min(bitmap.width, bitmap.height) * MARGIN));
  try {
    if (bitmap.rgba) {
      const at = (y * bitmap.width + x) * 4;
      return [bitmap.rgba[at] ?? 255, bitmap.rgba[at + 1] ?? 255, bitmap.rgba[at + 2] ?? 255];
    }
    if (!bitmap.bitmap) return [255, 255, 255];
    sampler ??= new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true });
    if (!sampler) return [255, 255, 255];
    sampler.drawImage(bitmap.bitmap, x, y, size, size, 0, 0, 1, 1);
    const [red = 255, green = 255, blue = 255] = sampler.getImageData(0, 0, 1, 1).data;
    return [red, green, blue];
  } catch {
    return [255, 255, 255];
  }
}

function rgb(red: number, green: number, blue: number): string {
  return `rgb(${red}, ${green}, ${blue})`;
}
