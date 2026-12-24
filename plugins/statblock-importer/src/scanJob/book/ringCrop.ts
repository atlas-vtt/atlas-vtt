import type { PictureCircle, TokenRing } from '../../atlas/tokenRing';
import type { Rect } from '../../geometry/rect';

/**
 * A square framed on a page as a token in Atlas's ring: the circle framed is the ring's opening, and what lies
 * beyond it, out to the picture's edge, is what the ring's band covers. Pure.
 */

/**
 * The square of the page a token's picture is drawn from, so that the circle in `rect` lands on `ring`'s opening.
 * It reaches beyond the page where the framed square lies near its edge: the picture is never shifted.
 */
export function ringCrop(rect: Rect, ring: TokenRing): Rect {
  const side = (rect[2] - rect[0]) / 2 / ring.opening.radius;
  const left = (rect[0] + rect[2]) / 2 - ring.opening.x * side;
  const top = (rect[1] + rect[3]) / 2 - ring.opening.y * side;
  return [left, top, left + side, top + side];
}

/** Fingerprint of the ring opening applied when drawing a token crop; `'none'` without a ring. */
export function ringKey(ring: TokenRing | null): string {
  if (!ring) return 'none';
  const { x, y, radius } = ring.opening;
  return `${x.toFixed(4)},${y.toFixed(4)},${radius.toFixed(4)}`;
}

/** `ring`'s outer edge around a framed square, in fractions of the square's side from its top-left corner. */
export function ringAroundSquare(ring: TokenRing): PictureCircle {
  const perPicture = 1 / (2 * ring.opening.radius);
  return {
    x: 0.5 + (ring.outer.x - ring.opening.x) * perPicture,
    y: 0.5 + (ring.outer.y - ring.opening.y) * perPicture,
    radius: ring.outer.radius * perPicture,
  };
}

/** A box in fractions of another box's side, from its top-left corner. */
export interface FramedBox {
  readonly left: number;
  readonly top: number;
  readonly side: number;
}

/**
 * Where a framed square's art lies in the box of the whole token, ring included: the ring's outer edge touches that
 * box's sides, and the art's circle is the ring's opening. Without a ring the art is the whole box.
 */
export function artInToken(ring: TokenRing | null): FramedBox {
  if (!ring) return { left: 0, top: 0, side: 1 };
  const around = ringAroundSquare(ring);
  const side = 1 / (2 * around.radius);
  return { left: (around.radius - around.x) * side, top: (around.radius - around.y) * side, side };
}
