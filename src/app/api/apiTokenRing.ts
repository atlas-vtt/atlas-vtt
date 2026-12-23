import { tokenCropPlacement } from '../packages/components/asset-manager/token-creator/cropMath';
import { getTokenRingOuterDiameter, tokenRingOpening } from '../pixi/token-renderer/tokenRingMetrics';
import { builtInRingPicture, IRON_RING_ID, shownBuiltInRing } from '../tokenLooks/builtInRings';
import { lookSource } from '../tokenLooks/lookSource';
import { computeTokenPixelSize, computeTokenStrokeWidth } from '../pixi/token-renderer/tokenSizing';
import type { PictureCircle, TokenRing } from './apiTypes';

/** The cell a medium token is measured on: the ring's share of a token barely changes with the grid's size. */
const CELL = 70;

/**
 * `libraryTokens.ring`: the ring of a medium token over a picture handed to `libraryTokens.create`, which draws the art from the
 * middle of the picture (`convertTokenArt`'s crop, `tokenCropPlacement` at zoom 1) and the ring around that art. Its
 * picture is the default ring's (iron where the default is none), which the map draws around tokens without a choice.
 */
export function tokenRing(): TokenRing {
  const art = computeTokenPixelSize(CELL, 1);
  const stroke = computeTokenStrokeWidth(CELL);
  const pictureSide = art * tokenCropPlacement(1, { x: 0, y: 0 }).width;
  const circle = (y: number, radius: number): PictureCircle => Object.freeze({ x: 0.5, y: 0.5 + y / pictureSide, radius: radius / pictureSide });
  const ring = lookSource.defaultRing() ?? shownBuiltInRing(IRON_RING_ID)!;
  const opening = tokenRingOpening(ring.opening, art, stroke);
  const picture = lookSource.pictureUrl(ring.picture) ?? builtInRingPicture(IRON_RING_ID)!;
  return Object.freeze({ opening: circle(opening.y, opening.radius), outer: circle(0, getTokenRingOuterDiameter(art, stroke) / 2), picture });
}
