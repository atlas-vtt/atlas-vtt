import type { TextureSource } from 'pixi.js';
import type { LookBox } from '../../../../tokenLooks/lookLayout';
import { textureCanvas } from '../../../utils/textureCanvas';

/** Cells across a picture as it is asked. */
const SIDE = 48;
const alphas = new WeakMap<TextureSource, Uint8ClampedArray | null>();

function read(picture: TextureSource): Uint8ClampedArray | null {
  const resource: unknown = picture.resource;
  const drawn = resource && !ArrayBuffer.isView(resource) ? textureCanvas(SIDE, SIDE) : null;
  if (!drawn) return null;
  try {
    drawn.context.drawImage(resource as CanvasImageSource, 0, 0, SIDE, SIDE);
    return drawn.context.getImageData(0, 0, SIDE, SIDE).data;
  } catch {
    // A picture whose pixels the page may not read.
    return null;
  }
}

/**
 * Whether `picture`, drawn over `box`, hides all that lies within `radius` of the token's middle, also seen from aside,
 * where it lies up to `shift` off; false where that cannot be known.
 */
export function hidesWithin(picture: TextureSource, box: LookBox, radius: number, shift: number): boolean {
  if (Math.min(-box.x, box.x + box.width, -box.y, box.y + box.height) < radius) return false;
  let rgba = alphas.get(picture);
  if (rgba === undefined) alphas.set(picture, rgba = read(picture));
  if (!rgba) return false;
  const [cellX, cellY] = [box.width / SIDE, box.height / SIDE];
  for (let i = 0; i < SIDE * SIDE; i++) {
    const x = box.x + ((i % SIDE) + 0.5) * cellX;
    const y = box.y + (Math.floor(i / SIDE) + 0.5) * cellY;
    if (rgba[i * 4 + 3]! < 254 && Math.hypot(x, y) < radius + shift + Math.max(cellX, cellY)) return false;
  }
  return true;
}
