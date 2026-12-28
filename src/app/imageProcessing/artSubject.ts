import type { FramePlacement } from './imageJob';
import type { Size } from './imageLayout';
import { labOfBytes } from './oklab';

/**
 * What a token's framing reads from cut-out art: where its subject is, how
 * light it is, and whether it brings a painted ground shadow. Pure: it works on
 * RGBA bytes, in a worker and in tests alike.
 */

/** Alpha from which a pixel belongs to the subject, a painted shadow's faint parts included. */
const SUBJECT_ALPHA = 24;
/** Alpha from which a pixel is the subject's own body, not a shadow or a soft edge. */
const SOLID_ALPHA = Math.round(0.85 * 255);
/** Space kept around a subject in a crop that holds all of it, as a share of the crop's side on each side. */
export const SUBJECT_MARGIN = 0.05;
/** The band along the subject's bottom where a painted ground shadow lies, as a share of its height. */
const GROUND_BAND = 0.3;
/** A painted shadow is soft (alpha between these) and dark (OKLab L below `SHADOW_LIGHTNESS`). */
const SOFT_ALPHA = [Math.round(0.04 * 255), Math.round(0.85 * 255)] as const;
const SHADOW_LIGHTNESS = 0.55;
/**
 * Share of the ground band's alpha that soft, dark pixels must hold for the
 * art to bring its own ground shadow. Painted shadows measured 0.15 to 0.45,
 * art without one at most 0.03.
 */
export const PAINTED_SHADOW_SHARE = 0.08;

/** A box in pixels: left and top inclusive, right and bottom exclusive. */
export interface PixelBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** The box around every pixel of the subject, or null where the art shows nothing. */
export function alphaBox(rgba: Uint8ClampedArray, width: number, height: number, threshold = SUBJECT_ALPHA): PixelBox | null {
  let left = width;
  let top = height;
  let right = 0;
  let bottom = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if ((rgba[(y * width + x) * 4 + 3] ?? 0) < threshold) continue;
      left = Math.min(left, x);
      right = Math.max(right, x + 1);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y + 1);
    }
  }
  return right > left && bottom > top ? { left, top, right, bottom } : null;
}

/** The square, in the art's pixels, a crop shows of art of `art` size. */
function cropSquare(placement: FramePlacement, art: Size): PixelBox {
  const side = art.width / placement.width;
  const left = art.width / 2 - placement.centerX * side;
  const top = art.height / 2 - placement.centerY * side;
  return { left, top, right: left + side, bottom: top + side };
}

/** Whether `placement` shows all of `box` (in the art's pixels), so it cuts nothing of the subject. */
export function cropHolds(placement: FramePlacement, art: Size, box: PixelBox): boolean {
  const square = cropSquare(placement, art);
  return square.left <= box.left && square.top <= box.top && square.right >= box.right && square.bottom >= box.bottom;
}

/** The crop that shows all of `box` (in the art's pixels) in its middle, with `SUBJECT_MARGIN` around it. */
export function subjectPlacement(art: Size, box: PixelBox): FramePlacement {
  const side = Math.max(box.right - box.left, box.bottom - box.top) / (1 - 2 * SUBJECT_MARGIN);
  const centreX = (box.left + box.right) / 2;
  const centreY = (box.top + box.bottom) / 2;
  return {
    centerX: 0.5 + (art.width / 2 - centreX) / side,
    centerY: 0.5 + (art.height / 2 - centreY) / side,
    width: art.width / side,
  };
}

/** Mean OKLab lightness of the subject's own body (soft edges and shadows left out); null where there is none. */
export function subjectLightness(rgba: Uint8ClampedArray): number | null {
  let sum = 0;
  let count = 0;
  for (let index = 0; index + 3 < rgba.length; index += 4) {
    if ((rgba[index + 3] ?? 0) < SOLID_ALPHA) continue;
    sum += labOfBytes(rgba[index] ?? 0, rgba[index + 1] ?? 0, rgba[index + 2] ?? 0)[0];
    count++;
  }
  return count > 0 ? sum / count : null;
}

/**
 * Whether the art brings its own ground shadow: a soft, semi-transparent dark
 * region along the bottom of its subject, as painted creatures standing on
 * nothing often have. Opaque art has none.
 */
export function hasPaintedShadow(rgba: Uint8ClampedArray, width: number, height: number): boolean {
  const box = alphaBox(rgba, width, height);
  if (!box) return false;
  const bandTop = Math.floor(box.bottom - (box.bottom - box.top) * GROUND_BAND);
  let mass = 0;
  let soft = 0;
  for (let y = Math.max(0, bandTop); y < box.bottom; y++) {
    for (let x = box.left; x < box.right; x++) {
      const index = (y * width + x) * 4;
      const alpha = rgba[index + 3] ?? 0;
      mass += alpha;
      if (alpha <= SOFT_ALPHA[0] || alpha >= SOFT_ALPHA[1]) continue;
      if (labOfBytes(rgba[index] ?? 0, rgba[index + 1] ?? 0, rgba[index + 2] ?? 0)[0] < SHADOW_LIGHTNESS) soft += alpha;
    }
  }
  return mass > 0 && soft / mass >= PAINTED_SHADOW_SHARE;
}
