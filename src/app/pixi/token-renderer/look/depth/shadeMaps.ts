import { BufferImageSource, type TextureSource } from 'pixi.js';
import { textureCanvas } from '../../../utils/textureCanvas';

/**
 * What a picture's shadow looks like however soft it falls: its outline blurred by four widths, worked out once. A shadow
 * of any softness is then one smooth read between two of them, where blurs made while drawing show their few reads.
 * Pure but for `shadeOf`: one byte of coverage a cell in, four out.
 */

/** Cells across the maps. */
export const SHADE_SIDE = 208;
/** How far the maps go on past the picture on every side, by its longer side: room for the widest blur. */
export const SHADE_PAD = 0.3;
/** The Gaussians' widths by the picture's longer side: the narrowest, and how many times wider each next one is. */
export const SHADE_WIDTHS = { least: 0.008, step: 2.7 } as const;

/** Boxes whose passes one after the other make a Gaussian of `sigma` cells: their half widths. */
function boxes(sigma: number): number[] {
  const passes = 3;
  const ideal = Math.sqrt((12 * sigma * sigma) / passes + 1);
  const low = Math.floor(ideal) - (Math.floor(ideal) % 2 === 0 ? 1 : 0);
  const narrow = Math.round((12 * sigma * sigma - passes * low * low - 4 * passes * low - 3 * passes) / (-4 * low - 4));
  return Array.from({ length: passes }, (_, i) => ((i < narrow ? low : low + 2) - 1) / 2);
}

/** `from` averaged over `half` cells either way along lines whose cells lie `step` apart and which start `other` apart; nothing lies past their ends. */
function averaged(from: Float32Array, side: number, step: number, other: number, half: number): Float32Array {
  const out = new Float32Array(from.length);
  const share = 1 / (2 * half + 1);
  for (let line = 0; line < side; line++) {
    const start = line * other;
    let sum = 0;
    for (let i = 0; i < half; i++) sum += from[start + i * step]!;
    for (let i = 0; i < side; i++) {
      if (i + half < side) sum += from[start + (i + half) * step]!;
      out[start + i * step] = sum * share;
      if (i >= half) sum -= from[start + (i - half) * step]!;
    }
  }
  return out;
}

/** The four blurs of `alpha` (`side` × `side` coverage, 0 to 255), a channel each. `across` is how many cells the picture's longer side takes. */
export function shadeMaps(alpha: ArrayLike<number>, side: number, across: number): Uint8Array {
  const out = new Uint8Array(side * side * 4);
  let field: Float32Array = Float32Array.from(alpha);
  let had = 0;
  for (let level = 0; level < 4; level++) {
    const sigma = SHADE_WIDTHS.least * SHADE_WIDTHS.step ** level * across;
    // Blurring what is blurred already adds up by the squares.
    for (const half of boxes(Math.sqrt(sigma * sigma - had * had))) if (half > 0) field = averaged(averaged(field, side, 1, side, half), side, side, 1, half);
    had = sigma;
    for (let i = 0; i < field.length; i++) out[i * 4 + level] = Math.round(field[i]!);
  }
  return out;
}

const source = (resource: Uint8Array, side: number): BufferImageSource =>
  new BufferImageSource({ resource, width: side, height: side, format: 'rgba8unorm', scaleMode: 'linear', alphaMode: 'no-premultiply-alpha', label: 'token-shade' });

function read(picture: TextureSource): BufferImageSource | null {
  const { resource, pixelWidth, pixelHeight } = picture as { resource: unknown; pixelWidth: number; pixelHeight: number };
  const drawn = resource && !ArrayBuffer.isView(resource) ? textureCanvas(SHADE_SIDE, SHADE_SIDE) : null;
  if (!drawn) return null;
  const { context } = drawn;
  const across = SHADE_SIDE / (1 + 2 * SHADE_PAD);
  const scale = across / Math.max(pixelWidth, pixelHeight, 1);
  const [width, height] = [pixelWidth * scale, pixelHeight * scale];
  context.imageSmoothingQuality = 'high';
  try {
    context.drawImage(resource as CanvasImageSource, (SHADE_SIDE - width) / 2, (SHADE_SIDE - height) / 2, width, height);
    const { data } = context.getImageData(0, 0, SHADE_SIDE, SHADE_SIDE);
    return source(shadeMaps(Uint8Array.from({ length: SHADE_SIDE * SHADE_SIDE }, (_, i) => data[i * 4 + 3]!), SHADE_SIDE, across), SHADE_SIDE);
  } catch {
    // A picture whose pixels the page may not read.
    return null;
  }
}

const known = new WeakMap<TextureSource, BufferImageSource | null>();

/** The shade maps of a picture that stays as it is, kept as long as the picture; null where its pixels cannot be read. */
export function shadeOf(picture: TextureSource): TextureSource | null {
  const before = known.get(picture);
  if (before !== undefined) return before;
  const made = read(picture);
  known.set(picture, made);
  picture.once('destroy', () => {
    known.delete(picture);
    made?.destroy();
  });
  return made;
}
