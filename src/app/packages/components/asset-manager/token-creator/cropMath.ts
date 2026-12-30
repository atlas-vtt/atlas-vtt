import type { FramePlacement } from '../../../../imageProcessing/imageProcessing';
import { frameImageRect } from '../../../../imageProcessing/imageLayout';
import type { LookArt } from '../../../../tokenLooks/lookTypes';
import { ZOOM_MAX, ZOOM_MIN, type ImagePosition, type TokenPreview, type TokenPreviewPatch } from './types';

/** Diameter of the circular token crop as a fraction of the well. Mirrors the 10% mask inset in _card.scss. */
export const TOKEN_CROP_FRACTION = 0.8;

/**
 * Zoom at which a whole image spans the crop circle. A ringed token shows its stored
 * image that way on the map, so editing one starts here.
 */
export const STORED_IMAGE_SCALE = TOKEN_CROP_FRACTION;

/** The token's outer edge in a creator card's well, as a fraction of the well: the ring at 88 % around the 80 % crop circle (`_card.scss`). */
export const CARD_TOKEN_FRACTION = 0.88;

type Crop = Required<Pick<TokenPreviewPatch, 'imageScale' | 'imagePosition'>>;

/** The zoom and position at which a card shows whole art where a look has it: `cardArt` the other way round. */
function cropOfArt(art: LookArt, size: ImageAspect, framed: boolean): Crop {
  const scale = framed ? (art.scale * CARD_TOKEN_FRACTION) / Math.max(1, size.height / size.width) : art.scale;
  return { imageScale: scale, imagePosition: { x: art.x * CARD_TOKEN_FRACTION, y: art.y * CARD_TOKEN_FRACTION } };
}

/**
 * Fresh uploads and art stored without a ring, both the whole artwork, fill the
 * well; a stored ringed image fits the crop circle while the card is framed
 * (`cardFramed`). Ringless images fit the whole well at their natural aspect ratio.
 * An edited token's whole art lies where the token has it.
 */
export function cropReset(preview: Pick<TokenPreview, 'file' | 'storedRing' | 'storedArt'>, framed: boolean): Crop {
  if (!preview.file && preview.storedArt?.size) return cropOfArt(preview.storedArt.art, preview.storedArt.size, framed);
  const storedCrop = framed && !preview.file && preview.storedRing !== false;
  return { imageScale: storedCrop ? STORED_IMAGE_SCALE : 1, imagePosition: { x: 0, y: 0 } };
}

/** How far a card zooms: an edited token's whole art from all of it in the ring to at least as close as it was opened. */
export function zoomRange(preview: Pick<TokenPreview, 'file' | 'storedRing' | 'storedArt'>, framed: boolean): { readonly min: number; readonly max: number } {
  const size = preview.file ? undefined : preview.storedArt?.size;
  if (!size) return { min: ZOOM_MIN, max: ZOOM_MAX };
  return { min: framed ? ZOOM_MIN * Math.min(1, size.width / size.height) : ZOOM_MIN, max: Math.max(ZOOM_MAX, cropReset(preview, framed).imageScale) };
}

/** A card zoomed to `scale`, within its range: what lies in the middle of the ring stays there. */
export function zoomedTo(preview: Pick<TokenPreview, 'file' | 'storedRing' | 'storedArt' | 'imageScale' | 'imagePosition'>, framed: boolean, scale: number): Crop {
  const { min, max } = zoomRange(preview, framed);
  const imageScale = Math.min(max, Math.max(min, scale));
  const by = imageScale / preview.imageScale;
  return { imageScale, imagePosition: { x: preview.imagePosition.x * by, y: preview.imagePosition.y * by } };
}

export interface ImageAspect {
  width: number;
  height: number;
}

/** Image rectangle in well units (1 = well width), origin at the well's top-left. */
export interface RenderedImageRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

function clampToLimit(value: number, limit: number): number {
  return Math.max(-limit, Math.min(limit, value));
}

/** Where the image sits in the well: `scale` wide, natural aspect, centred plus the drag offset. */
export function renderedImageRect(scale: number, position: ImagePosition, aspect: ImageAspect | null, fit?: FramePlacement['fit']): RenderedImageRect {
  return frameImageRect(aspect ?? { width: 1, height: 1 }, {
    centerX: 0.5 + position.x, centerY: 0.5 + position.y, width: scale, ...(fit && { fit }),
  }, 1);
}

/**
 * Keeps the image covering the centre of the crop: at high zoom every part of
 * it can be dragged into the circle, and at any zoom it can never leave it.
 */
export function clampImagePosition(position: ImagePosition, scale: number, aspect: ImageAspect | null, fit?: FramePlacement['fit']): ImagePosition {
  const { width, height } = renderedImageRect(scale, position, aspect, fit);
  return { x: clampToLimit(position.x, width / 2), y: clampToLimit(position.y, height / 2) };
}

/**
 * Where the image sits in the square around the token circle, the area a
 * token image keeps: `renderedImageRect` expressed in units of that square.
 */
export function tokenCropPlacement(scale: number, position: ImagePosition, framed = true): FramePlacement {
  const fraction = framed ? TOKEN_CROP_FRACTION : 1;
  const cropOrigin = (1 - fraction) / 2;
  const { left, top, width, height } = renderedImageRect(scale, position, null);
  return {
    centerX: (left + width / 2 - cropOrigin) / fraction,
    centerY: (top + height / 2 - cropOrigin) / fraction,
    width: width / fraction,
    ...(!framed && { fit: 'contain' as const }),
  };
}
