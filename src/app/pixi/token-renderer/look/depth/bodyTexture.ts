import { BufferImageSource, VideoSource, type TextureSource } from 'pixi.js';
import { textureCanvas } from '../../../utils/textureCanvas';
import { BODY_SIDE, bodyHeights } from './bodyHeights';

/** Compact alpha presence grid read from an art texture at `BODY_SIDE` resolution. */
export interface ArtAlphaMask {
  readonly width: number;
  readonly height: number;
  readonly bits: Uint32Array;
}

interface BodyEntry {
  readonly texture: BufferImageSource;
  readonly mask: ArtAlphaMask | null;
}

const heights = (data: Uint8Array, width: number, height: number): BufferImageSource =>
  new BufferImageSource({ resource: data, width, height, format: 'r8unorm', scaleMode: 'linear', alphaMode: 'no-premultiply-alpha', label: 'token-body' });

/** The heights and alpha mask of `art`'s picture; null where it cannot be read. */
function read(art: TextureSource): BodyEntry | null {
  const picture: unknown = art.resource;
  const scale = BODY_SIDE / Math.max(art.pixelWidth, art.pixelHeight, 1);
  // WebGL reads rows of whole four bytes: heights in any other width do not upload.
  const width = Math.max(1, Math.ceil((art.pixelWidth * scale) / 4)) * 4;
  const height = Math.max(4, Math.round(art.pixelHeight * scale));
  const drawn = picture && !ArrayBuffer.isView(picture) ? textureCanvas(width, height) : null;
  if (!drawn) return null;
  const { context } = drawn;
  context.imageSmoothingQuality = 'high';
  try {
    context.drawImage(picture as CanvasImageSource, 0, 0, width, height);
    const rgba = context.getImageData(0, 0, width, height).data;
    const count = width * height;
    const bits = new Uint32Array(Math.ceil(count / 32));
    for (let i = 0; i < count; i++) if (rgba[i * 4 + 3]! > 0) bits[i >>> 5]! |= 1 << (i & 31);
    return { texture: heights(bodyHeights(rgba, width, height), width, height), mask: { width, height, bits } };
  } catch {
    // A picture whose pixels the page may not read stands out as one flat sheet.
    return null;
  }
}

let level: BufferImageSource | null = null;
/** A figure of one height, for art that moves: heights read from one of its frames would bend the others wrongly. */
const flat = (): BufferImageSource => {
  if (!level || level.destroyed) level = heights(new Uint8Array([90]), 1, 1);
  return level;
};

const bodies = new WeakMap<TextureSource, BodyEntry>();

function entryOf(art: TextureSource, moves: boolean): BodyEntry | null {
  if (moves || art instanceof VideoSource) return null;
  const known = bodies.get(art);
  if (known) return known;
  const made = read(art);
  if (!made) return null;
  bodies.set(art, made);
  art.once('destroy', () => made.texture.destroy());
  return made;
}

/** How far each part of `art` stands out (`bodyHeights`): worked out once, about 3 ms, and kept as long as the art itself. */
export function bodyOf(art: TextureSource, moves: boolean): TextureSource {
  return entryOf(art, moves)?.texture ?? flat();
}

/** Compact alpha presence grid for static `art`; null when moving or unreadable. */
export function artMaskOf(art: TextureSource, moves: boolean): ArtAlphaMask | null {
  return entryOf(art, moves)?.mask ?? null;
}
