import { tokenCropPlacement } from '../packages/components/asset-manager/token-creator/cropMath';
import { getTokenRingOuterDiameter, tokenRingOpening } from '../pixi/token-renderer/tokenRingMetrics';
import { TOKEN_RINGS, tokenRingStyle } from '../pixi/token-renderer/tokenRingStyle';
import { computeTokenPixelSize, computeTokenStrokeWidth } from '../pixi/token-renderer/tokenSizing';
import type { PictureCircle, TokenRing } from './apiTypes';

/** The cell a medium token is measured on: the ring's share of a token barely changes with the grid's size. */
const CELL = 70;

/**
 * `libraryTokens.ring`: the ring of a medium token over a picture handed to `libraryTokens.create`, which draws the art from the
 * middle of the picture (`convertTokenArt`'s crop, `tokenCropPlacement` at zoom 1) and the ring around that art. Its
 * picture is the map's own, of the kind the GM chose (`tokenRingStyle.ts`), which the bundle holds once.
 */
export function tokenRing(): TokenRing {
  const art = computeTokenPixelSize(CELL, 1);
  const stroke = computeTokenStrokeWidth(CELL);
  const pictureSide = art * tokenCropPlacement(1, { x: 0, y: 0 }).width;
  const circle = (y: number, radius: number): PictureCircle => Object.freeze({ x: 0.5, y: 0.5 + y / pictureSide, radius: radius / pictureSide });
  const ring = TOKEN_RINGS[tokenRingStyle()];
  const opening = tokenRingOpening(ring.opening, art, stroke);
  return Object.freeze({ opening: circle(opening.y, opening.radius), outer: circle(0, getTokenRingOuterDiameter(art, stroke) / 2), picture: ring.picture });
}
