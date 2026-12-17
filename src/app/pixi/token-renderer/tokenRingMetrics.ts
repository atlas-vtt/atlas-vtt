/**
 * Shared token ring geometry.
 *
 * `tokenSize` is the token sprite diameter (content area). The ring should sit just
 * outside that by the grid stroke inset on both sides so 1x tokens hug one full cell;
 * unframed art reaches out to that edge itself (`unframedArtDiameter`).
 */

export function getTokenRingOuterDiameter(
  tokenSize: number,
  strokeWidth: number = 4,
  ringScale: number = 1,
): number {
  const safeTokenSize = Number.isFinite(tokenSize) && tokenSize > 0 ? tokenSize : 70;
  const safeStrokeWidth = Number.isFinite(strokeWidth) && strokeWidth > 0 ? strokeWidth : 4;
  const safeScale = Number.isFinite(ringScale) && ringScale > 0 ? ringScale : 1;

  return safeTokenSize + safeStrokeWidth * 2 * safeScale;
}

export function getTokenRingCenterRadius(
  tokenSize: number,
  strokeWidth: number = 4,
  ringScale: number = 1,
): number {
  const safeTokenSize = Number.isFinite(tokenSize) && tokenSize > 0 ? tokenSize : 70;
  const outerDiameter = getTokenRingOuterDiameter(safeTokenSize, strokeWidth, ringScale);
  // Center of the visible ring band.
  return (outerDiameter + safeTokenSize) / 4;
}

/**
 * The opening of the ring image, where a framed token's art shows through its band: a circle in fractions of the
 * ring's outer radius, its centre above the ring's (`y` < 0) since the band is drawn thicker below. The map's ring
 * (`token-ring.webp`) and the portraits' (`token-ring-small.webp`) share it, as `tokenRingOpening.gpu.test.ts` measures.
 */
export const TOKEN_RING_OPENING = Object.freeze({ y: -0.048, radius: 0.715 });

/** A circle on a token's vertical through its centre, in world pixels: `y` below the centre, negative above. */
export interface TokenRingCircle {
  y: number;
  radius: number;
}

/** The part of a framed token's art its ring leaves visible, for a ring drawn as `getTokenRingOuterDiameter` sizes it. */
export function tokenRingOpening(tokenSize: number, strokeWidth: number = 4, ringScale: number = 1): TokenRingCircle {
  const outerRadius = getTokenRingOuterDiameter(tokenSize, strokeWidth, ringScale) / 2;
  return { y: TOKEN_RING_OPENING.y * outerRadius, radius: TOKEN_RING_OPENING.radius * outerRadius };
}

/**
 * Diameter that unframed art fits within: the ring's outer edge (at ring size 1), so a token without
 * a ring looks as large as one with it and fills its cell as Foundry and Owlbear Rodeo draw such art.
 */
export function unframedArtDiameter(tokenSize: number, strokeWidth: number): number {
  return getTokenRingOuterDiameter(tokenSize, strokeWidth);
}

/** The size art is drawn at for a token `size` wide. */
export interface TokenArtBox {
  width: number;
  height: number;
}

/**
 * Framed art fills the disc inside its ring; unframed art keeps its proportions and fits the
 * ring's outer diameter, so the two look alike in size.
 */
export function tokenArtBox(size: number, strokeWidth: number, framed: boolean, artWidth: number, artHeight: number): TokenArtBox {
  if (framed) return { width: size, height: size };
  const diameter = unframedArtDiameter(size, strokeWidth);
  const width = artWidth || 1;
  const height = artHeight || 1;
  const longest = Math.max(width, height);
  return { width: diameter * width / longest, height: diameter * height / longest };
}
