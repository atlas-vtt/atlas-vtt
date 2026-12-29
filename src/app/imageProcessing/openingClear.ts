import type { FramePlacement, Size } from './imageJob';
import { fitWithin, frameImageRect } from './imageLayout';

/**
 * What of a token's opening its art leaves clear, as it lies there: the one measure behind whether vellum shows behind
 * art, for a card, a panel and a save alike. Pure, so the image workers and the panels count the same way.
 */

/** The alpha of a picture at a few pixels a side, row by row. */
export interface AlphaMask {
  readonly width: number;
  readonly height: number;
  readonly alpha: Uint8Array;
}

/** Longer side of a mask: fine enough for art zoomed in three times over the opening. */
export const MASK_SIDE = 128;
/** Side of the square the opening is sampled on. */
const SAMPLE = 64;
/** Alpha below which art leaves a pixel clear. */
const CLEAR_ALPHA = 128;

/** The size a mask of a picture of `size` has. */
export const maskSize = (size: Size): Size => fitWithin(size, MASK_SIDE, MASK_SIDE);

/** The mask of `rgba`, a picture of `width` × `height` already drawn at its mask size. */
export function alphaMaskOf(rgba: Uint8ClampedArray, width: number, height: number): AlphaMask {
  const alpha = new Uint8Array(width * height);
  for (let index = 0; index < alpha.length; index++) alpha[index] = rgba[index * 4 + 3] ?? 0;
  return { width, height, alpha };
}

/**
 * The share of the disc inside a frame `aspect` times as high as wide that art of `art` size at `placement` leaves
 * clear (`renderVellum` lays it out the same). `mask` null is art opaque all over; beyond the art's edge is clear.
 */
export function clearInOpening(mask: AlphaMask | null, art: Size, placement: FramePlacement, aspect: number): number {
  const rect = frameImageRect(art, placement, SAMPLE);
  const radius = (SAMPLE / 2) * Math.min(aspect, 1 / aspect);
  const r2 = radius * radius;
  const middle = SAMPLE / 2;
  const invW = 1 / rect.width;
  const invH = 1 / rect.height;
  const maskW = mask ? mask.width : 0;
  const maskH = mask ? mask.height : 0;
  const maskAlpha = mask ? mask.alpha : null;
  let inside = 0;
  let clear = 0;
  for (let y = 0; y < SAMPLE; y++) {
    const dy = y + 0.5 - middle;
    const dy2 = dy * dy;
    if (dy2 > r2) continue;
    const v = (y + 0.5 - rect.top) * invH;
    const vOut = v < 0 || v >= 1;
    const rowOffset = maskAlpha && !vOut ? Math.floor(v * maskH) * maskW : -1;
    for (let x = 0; x < SAMPLE; x++) {
      const dx = x + 0.5 - middle;
      if (dx * dx + dy2 > r2) continue;
      inside++;
      if (vOut) {
        clear++;
        continue;
      }
      const u = (x + 0.5 - rect.left) * invW;
      if (u < 0 || u >= 1) {
        clear++;
      } else if (maskAlpha) {
        const alpha = maskAlpha[rowOffset + Math.floor(u * maskW)] ?? 0;
        if (alpha < CLEAR_ALPHA) clear++;
      }
    }
  }
  return inside > 0 ? clear / inside : 0;
}
