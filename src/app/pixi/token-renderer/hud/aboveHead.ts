/** Between what stands over a token's head and the ring or badges under it, in screen pixels. */
const GAP = 3;
/** How far up over a token's middle its condition badges reach, in UI units. */
const BADGES_TOP = 39;

/** A stretch above and below a token's middle, in world units. */
export interface Band {
  readonly minY: number;
  readonly maxY: number;
}

/**
 * Where the name and bars, `height` tall together, of a token with another right below may stand instead:
 * over its head, clear of its ring, which reaches `ring` up, and of its badges. In world units, `pixel` of them
 * to one of the screen; `badgeScale` is the badges', 0 without any.
 */
export function bandAbove(ring: number, badgeScale: number, height: number, pixel: number): Band {
  const maxY = -Math.max(ring, BADGES_TOP * badgeScale) - GAP * pixel;
  return { minY: maxY - height, maxY };
}

/**
 * How much of the name and the bars shows (0 to 1), `away` of the way from their place under the token
 * to the one over its head, and whether they are there: they never travel across the art, but go out at
 * the one and come up at the other.
 */
export function crossing(away: number): { over: boolean; alpha: number } {
  return { over: away > 0.5, alpha: Math.abs(1 - 2 * away) };
}
