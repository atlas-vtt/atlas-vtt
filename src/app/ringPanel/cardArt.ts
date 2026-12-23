import { renderedImageRect, TOKEN_CROP_FRACTION, type ImageAspect } from '../packages/components/asset-manager/token-creator/cropMath';
import type { ImagePosition } from '../packages/components/asset-manager/token-creator/types';
import { LOOK_SCALE, type LookArt } from '../tokenLooks/lookTypes';

/** The token's outer edge in a creator card's well, as a fraction of the well: the ring at 88 % around the 80 % crop circle. */
export const CARD_TOKEN_FRACTION = TOKEN_CROP_FRACTION * (78 / 70);

const round = (value: number): number => Math.round(value * 10_000) / 10_000;

/**
 * Where a card's zoom and drag put the whole art, in token diameters (`LookArt`): framed art as the
 * crop editor shows it in the well, unframed art its longer side `scale` diameters long, so zoom 1
 * fits the square and larger reaches past it, up to `LOOK_SCALE.max`.
 */
export function cardArt(picture: string, scale: number, position: ImagePosition, aspect: ImageAspect | null, framed: boolean): LookArt {
  const unit = CARD_TOKEN_FRACTION;
  const longest = framed ? (() => {
    const { width, height } = renderedImageRect(scale, position, aspect);
    return Math.max(width, height) / unit;
  })() : scale;
  return {
    picture,
    scale: round(Math.min(LOOK_SCALE.max, Math.max(LOOK_SCALE.min, longest))),
    x: round(position.x / unit),
    y: round(position.y / unit),
  };
}
