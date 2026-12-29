import { BufferImageSource, type TextureSource } from 'pixi.js';
import { textureCanvas } from '../../../utils/textureCanvas';

/**
 * What a picture's shadow looks like however soft it falls: its outline blurred by four widths, worked out once. A shadow
 * of any softness is then one smooth read between two of them, where blurs made while drawing show their few reads.
 * Pure but for `shadeOf`: RGBA in, four bytes of coverage a cell out.
 */

/** Cells across the maps. */
export const SHADE_SIDE = 160;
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

/** Writes `from` averaged over `half` cells either way to `to`, along lines whose cells lie `step` apart and which start `other` apart; nothing lies past their ends. */
function average(from: Float32Array, to: Float32Array, side: number, step: number, other: number, half: number): void {
  const share = 1 / (2 * half + 1);
  const ahead = half * step;
  for (let line = 0; line < side; line++) {
    const start = line * other;
    const end = start + side * step;
    let sum = 0;
    for (let at = start; at < start + ahead; at += step) sum += from[at]!;
    for (let at = start; at < end; at += step) {
      if (at + ahead < end) sum += from[at + ahead]!;
      to[at] = sum * share;
      if (at - ahead >= start) sum -= from[at - ahead]!;
    }
  }
}

/** What every picture's blurs are worked out in, one after the other. */
let scratch: [Float32Array, Float32Array] | null = null;

/** The four blurs of the alpha of `rgba` (`side` × `side` cells), a channel each. `across` is how many cells the picture's longer side takes. */
export function shadeMaps(rgba: ArrayLike<number>, side: number, across: number): Uint8Array {
  if (scratch?.[0].length !== side * side) scratch = [new Float32Array(side * side), new Float32Array(side * side)];
  const [field, other] = scratch;
  const out = new Uint8Array(side * side * 4);
  // What one can see through, smoke or a glow, throws less of a shadow still than it covers.
  for (let i = 0; i < field.length; i++) field[i] = rgba[i * 4 + 3]! ** 2 / 255;
  let had = 0;
  for (let level = 0; level < 4; level++) {
    const sigma = SHADE_WIDTHS.least * SHADE_WIDTHS.step ** level * across;
    // Blurring what is blurred already adds up by the squares.
    for (const half of boxes(Math.sqrt(sigma * sigma - had * had))) {
      if (half === 0) continue;
      average(field, other, side, 1, side, half);
      average(other, field, side, side, 1, half);
    }
    had = sigma;
    // The widest says where a shadow may fall at all (`artCast`): little is never none in it.
    const least = level === 3 ? 0.02 : 0.5;
    for (let i = 0; i < field.length; i++) out[i * 4 + level] = field[i]! > least ? Math.max(1, field[i]! + 0.5) : 0;
  }
  return out;
}

const source = (resource: Uint8Array, side: number): BufferImageSource =>
  new BufferImageSource({ resource, width: side, height: side, format: 'rgba8unorm', scaleMode: 'linear', alphaMode: 'no-premultiply-alpha', label: 'token-shade' });

/** The maps of `picture` shown `aspect` times as wide as high. */
function read(picture: TextureSource, aspect: number): BufferImageSource | null {
  const resource: unknown = picture.resource;
  const drawn = resource && !ArrayBuffer.isView(resource) ? textureCanvas(SHADE_SIDE, SHADE_SIDE) : null;
  if (!drawn) return null;
  const { context } = drawn;
  const across = SHADE_SIDE / (1 + 2 * SHADE_PAD);
  const [width, height] = [across * Math.min(1, aspect), across / Math.max(1, aspect)];
  context.imageSmoothingQuality = 'high';
  try {
    context.drawImage(resource as CanvasImageSource, (SHADE_SIDE - width) / 2, (SHADE_SIDE - height) / 2, width, height);
    return source(shadeMaps(context.getImageData(0, 0, SHADE_SIDE, SHADE_SIDE).data, SHADE_SIDE, across), SHADE_SIDE);
  } catch {
    // A picture whose pixels the page may not read.
    return null;
  }
}

/** By how a picture is shown: a ring's round opening stretches a token's own art to a square. */
const known = new WeakMap<TextureSource, Map<string, BufferImageSource | null>>();

/** The shade maps of a picture that stays as it is, shown in `box`, kept as long as the picture; null where its pixels cannot be read. */
export function shadeOf(picture: TextureSource, box: { readonly width: number; readonly height: number }): TextureSource | null {
  const aspect = box.width / box.height;
  let shown = known.get(picture);
  if (!shown) {
    const maps = new Map<string, BufferImageSource | null>();
    known.set(picture, shown = maps);
    picture.once('destroy', () => {
      known.delete(picture);
      for (const made of maps.values()) made?.destroy();
    });
  }
  const key = aspect.toFixed(2);
  const before = shown.get(key);
  if (before !== undefined) return before;
  const made = read(picture, aspect);
  shown.set(key, made);
  return made;
}
