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
  const outer = getTokenRingOuterDiameter(art, stroke);
  const pictureSide = art * tokenCropPlacement(1, { x: 0, y: 0 }).width;
  const circle = (y: number, radius: number): PictureCircle => Object.freeze({ x: 0.5, y: 0.5 + y / pictureSide, radius: radius / pictureSide });
  const wanted = lookSource.defaultRing();
  const url = wanted && lookSource.pictureUrl(wanted.picture);
  // A ring whose picture is not there yet is drawn as iron: its opening and its picture alike.
  const ring = url ? wanted : shownBuiltInRing(IRON_RING_ID)!;
  const picture = url ?? builtInRingPicture(IRON_RING_ID)!;
  // An own ring's opening lies on the token's centre, as wide as the ring spans (`lookLayout.ts`).
  const opening = ring.builtIn ? tokenRingOpening(ring.opening, art, stroke) : { y: 0, radius: (ring.opening.radius * ring.span * outer) / 2 };
  return Object.freeze({ opening: circle(opening.y, opening.radius), outer: circle(0, outer / 2), picture });
}
