import { BufferImageSource, type TextureSource } from 'pixi.js';
import type { LookBox } from '../../../../tokenLooks/lookLayout';
import { textureCanvas } from '../../../utils/textureCanvas';

/**
 * A vellum has the shadows of the art that lies on it painted in (`frameBackdrop.ts`), which stay where they are while
 * a token's light moves. They are two blurs of the art's own outline, so how dark they are can be measured in the
 * picture and what they took from the paper given back: the shader then casts shadows of its own on clean paper.
 */

/** Cells across the background. */
const SIDE = 128;
/** The shadows as they are painted, by the side of the frame: a soft one a little lower and a close one. */
const DROP = { sigma: 16 / 768, down: 0.014 } as const;
const CONTACT = { sigma: 6 / 768, alpha: 0.18 } as const;
/** The strengths a drop shadow is painted in lie between these; what measures otherwise is no such shadow. */
const PAINTED = { least: 0.05, most: 0.55 } as const;
/** How much of the light and dark of the picture the shadow has to explain: a picture that is no vellum has reasons of its own. */
const EXPLAINED = 0.35;

/** `field` blurred along its rows, or its columns, by a Gaussian of `sigma` cells, `down` cells further on. */
function blurredAlong(from: Float32Array, columns: boolean, sigma: number, down = 0): Float32Array {
  const reach = Math.ceil(sigma * 2.6);
  const weights = Float32Array.from({ length: reach * 2 + 1 }, (_, i) => Math.exp(-((i - reach) ** 2) / (2 * sigma * sigma)));
  const whole = weights.reduce((sum, weight) => sum + weight, 0);
  const shift = Math.round(down);
  // A line with clear cells around it, so no read has to ask whether it is still inside.
  const line = new Float32Array(SIDE + 2 * reach + shift);
  const [step, other] = columns ? [SIDE, 1] : [1, SIDE];
  const out = new Float32Array(from.length);
  for (let row = 0; row < SIDE; row++) {
    for (let at = 0; at < SIDE; at++) line[at + reach + shift] = from[row * other + at * step]!;
    for (let at = 0; at < SIDE; at++) {
      let sum = 0;
      for (let i = 0; i < weights.length; i++) sum += weights[i]! * line[at + i]!;
      out[row * other + at * step] = sum / whole;
    }
    line.fill(0);
  }
  return out;
}

/** `alpha` as the painter blurs it: by shares of the longer side of a frame whose sides are `across` and `down` of that. */
const shadowOf = (alpha: Float32Array, sigma: number, lower: number, [across, down]: Sides): Float32Array =>
  blurredAlong(blurredAlong(alpha, false, (sigma / across) * SIDE), true, (sigma / down) * SIDE, (lower / down) * SIDE);

/** `picture` laid over `box` as `frame` shows it, as `SIDE` × `SIDE` RGBA. */
function pixelsIn(picture: TextureSource, box: LookBox, frame: LookBox): Uint8ClampedArray | null {
  const drawn = textureCanvas(SIDE, SIDE);
  if (!drawn || !picture.resource || ArrayBuffer.isView(picture.resource)) return null;
  const { context } = drawn;
  const [across, down] = [SIDE / frame.width, SIDE / frame.height];
  context.imageSmoothingQuality = 'high';
  context.drawImage(picture.resource as CanvasImageSource, (box.x - frame.x) * across, (box.y - frame.y) * down, box.width * across, box.height * down);
  return context.getImageData(0, 0, SIDE, SIDE).data;
}

/** The width and height of a frame by its longer side. */
type Sides = readonly [number, number];

/** What a painted shadow left of its paper in each cell, 0 to 1, and how light the paper is without it, 0 to 1. */
export interface ShadeLeft { readonly left: Float32Array; readonly paper: number }

/**
 * The shadow painted on a background, from the background's pixels and those of the art as it lies on it; null where no
 * shadow of that art is painted there.
 */
export function shadeLeft(back: Uint8ClampedArray, art: Uint8ClampedArray, sides: Sides = [1, 1]): ShadeLeft | null {
  const count = SIDE * SIDE;
  const alpha = new Float32Array(count);
  for (let i = 0; i < count; i++) alpha[i] = art[i * 4 + 3]! / 255;
  const drop = shadowOf(alpha, DROP.sigma, DROP.down, sides);
  const close = shadowOf(alpha, CONTACT.sigma, 0, sides);
  // What the close shadow leaves falls in a line with the soft one: light = paper × (1 - strength × drop).
  const light = new Float32Array(count);
  let meanDrop = 0;
  let meanLight = 0;
  for (let i = 0; i < count; i++) {
    close[i] = 1 - CONTACT.alpha * close[i]!;
    light[i] = (0.2126 * back[i * 4]! + 0.7152 * back[i * 4 + 1]! + 0.0722 * back[i * 4 + 2]!) / close[i]!;
    meanDrop += drop[i]! / count;
    meanLight += light[i]! / count;
  }
  let across = 0;
  let spreadDrop = 0;
  let spreadLight = 0;
  for (let i = 0; i < count; i++) {
    const [a, b] = [drop[i]! - meanDrop, light[i]! - meanLight];
    across += a * b;
    spreadDrop += a * a;
    spreadLight += b * b;
  }
  if (spreadDrop < 1e-3 * count || spreadLight === 0) return null;
  const slope = across / spreadDrop;
  const paper = meanLight - slope * meanDrop;
  const strength = -slope / paper;
  if (strength < PAINTED.least || strength > PAINTED.most || (across * across) / (spreadDrop * spreadLight) < EXPLAINED) return null;
  return { left: drop.map((value, i) => (1 - strength * value) * close[i]!), paper: Math.min(1, paper / 255) };
}

/** The shader divides by `left` and lets nothing come out lighter than `paper`. */
export interface PaintedShade { readonly left: TextureSource; readonly paper: number }
/** What was measured on each background, for each way art lies on it: null where nothing is painted. */
const kept = new WeakMap<TextureSource, Map<string, PaintedShade | null>>();

/** Where a background and the art on it lay when the background was painted, in one measure: not where a token on a map has them. */
export interface PaintedAt { readonly back: LookBox; readonly art: LookBox }

/** What the shadow painted on `back` left of its paper, for `art` laid on it as given: worked out once, about 1 ms, and kept with the background. */
export function paintedShade(back: TextureSource, art: TextureSource, at: PaintedAt): PaintedShade | null {
  const lies = [(at.art.x - at.back.x) / at.back.width, (at.art.y - at.back.y) / at.back.height, at.art.width / at.back.width, at.art.height / at.back.height].map((value) => value.toFixed(4));
  const key = [art.uid, ...lies].join();
  const shades = kept.get(back) ?? new Map<string, PaintedShade | null>();
  kept.set(back, shades);
  const known = shades.get(key);
  if (known !== undefined) return known;
  const longer = Math.max(at.back.width, at.back.height);
  let found: ShadeLeft | null = null;
  try {
    const paper = pixelsIn(back, at.back, at.back);
    const figure = pixelsIn(art, at.art, at.back);
    found = paper && figure && shadeLeft(paper, figure, [at.back.width / longer, at.back.height / longer]);
  } catch {
    // Pixels the page may not read: the picture stays as it is painted.
  }
  const left = found && new BufferImageSource({
    resource: Uint8Array.from(found.left, (value) => Math.round(value * 255)), width: SIDE, height: SIDE, format: 'r8unorm', scaleMode: 'linear', alphaMode: 'no-premultiply-alpha', label: 'token-painted-shade',
  });
  const shade = found && left && { left, paper: found.paper };
  shades.set(key, shade);
  const forget = (): void => {
    shades.delete(key);
    left?.destroy();
    back.off('destroy', forget);
    art.off('destroy', forget);
  };
  back.once('destroy', forget);
  art.once('destroy', forget);
  return shade;
}
