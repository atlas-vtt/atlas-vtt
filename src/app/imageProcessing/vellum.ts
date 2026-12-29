/**
 * The vellum a token's art stands on (the approved token look): a warm
 * gradient, lighter behind the head, tinted toward the art's own hue, with a
 * faint calfskin texture of milky clouds, soft streaks and pores. Pure: it
 * fills a pixel buffer, so it runs in a worker and in tests alike, and a seed
 * gives every token its own piece of skin, the same each time.
 */

import type { Rgb } from './oklab';
import { withContrast, type VellumColours } from './vellumContrast';
import { poreField, sample, skinFields } from './vellumNoise';

const CREAM: Rgb = [246 / 255, 239 / 255, 224 / 255];
const TAN: Rgb = [222 / 255, 207 / 255, 178 / 255];
/** How far the vellum moves toward the art's hue; one of the panel's quiet hues moves it less (`paintVellum`'s `tint`). */
export const TINT = 0.9;
/** Where the light sits, in frame units: behind a portrait's head. */
const LIGHT = { x: 0.5, y: 0.4 };
const CLOUDS = 0.036;
const STREAKS = 0.024;
const PORES = 0.01;
/** Gaussian noise of this spread breaks up banding in the smooth gradient. */
const DITHER = 1.2 / 255;

/** A 32-bit hash of `text` (FNV-1a). */
function hash(text: string): number {
  let value = 0x811c9dc5;
  for (let index = 0; index < text.length; index++) {
    value ^= text.charCodeAt(index);
    value = Math.imul(value, 0x01000193);
  }
  return value >>> 0;
}

/** A seeded generator of numbers in [0, 1) (mulberry32). */
export function seededRandom(seed: string): () => number {
  let state = hash(seed);
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A token shows a window of the skin two thirds as wide as the skin, as the
 * bake that made the approved look cut each token's piece from one larger
 * texture: the skin's features are measured in skin widths, and its clouds and
 * streaks are as strong as they are across the whole skin, so one token shows
 * calmer skin than another.
 */
const WINDOW = 2 / 3;
/** The slow features (clouds, streaks) are worked out on a grid of the skin at most this wide and read smoothly at every pixel. */
const COARSE = 384;

/**
 * The skin's texture as a multiplier around 1 per pixel of a `size` square:
 * clouds read through a warp, so they wander; soft streaks along the ridges of
 * another noise; a fine grain of pores (`vellumNoise.ts`, as the bake makes
 * them). Each seed shows its own window of its skin.
 */
export function vellumTexture(size: number, seed: string): Float32Array {
  const random = seededRandom(seed);
  const side = Math.min(Math.ceil(size / WINDOW), COARSE);
  const { clouds, streaks } = skinFields(random, side);
  const pores = poreField(random, size);
  const left = random() * (1 - WINDOW);
  const top = random() * (1 - WINDOW);
  const step = (WINDOW * (side - 1)) / Math.max(1, size - 1);
  const texture = new Float32Array(pores.length);
  for (let row = 0; row < size; row++) {
    const y = top * (side - 1) + row * step;
    for (let column = 0; column < size; column++) {
      const x = left * (side - 1) + column * step;
      const index = row * size + column;
      texture[index] = 1 + sample(clouds, side, x, y) * CLOUDS - Math.max(0, sample(streaks, side, x, y)) * STREAKS + pores[index]! * PORES;
    }
  }
  return texture;
}

/** HSV (each in [0, 1]) as RGB in [0, 1]. */
export function hsvToRgb(h: number, s: number, v: number): Rgb {
  const sector = Math.floor(h * 6) % 6;
  const f = h * 6 - Math.floor(h * 6);
  const p = v * (1 - s);
  const q = v * (1 - f * s);
  const t = v * (1 - (1 - f) * s);
  const table: readonly Rgb[] = [[v, t, p], [q, v, p], [p, v, t], [p, q, v], [t, p, v], [v, p, q]];
  return table[sector] ?? [v, v, v];
}

/**
 * The hue of an image's colourful, lit pixels (RGBA bytes), averaged around
 * the colour wheel and weighted by saturation times brightness; null where
 * nothing is coloured, which leaves the vellum its own warm tone.
 */
export function dominantHue(rgba: Uint8ClampedArray): number | null {
  let sin = 0;
  let cos = 0;
  let weight = 0;
  for (let index = 0; index + 3 < rgba.length; index += 4) {
    if ((rgba[index + 3] ?? 0) <= 0.6 * 255) continue;
    const r = (rgba[index] ?? 0) / 255;
    const g = (rgba[index + 1] ?? 0) / 255;
    const b = (rgba[index + 2] ?? 0) / 255;
    const max = Math.max(r, g, b);
    const chroma = max - Math.min(r, g, b);
    if (chroma === 0) continue;
    const hue = max === r ? ((g - b) / chroma + 6) % 6 : max === g ? (b - r) / chroma + 2 : (r - g) / chroma + 4;
    // Saturation times brightness, which is the chroma itself.
    const w = chroma;
    const angle = (hue / 6) * 2 * Math.PI;
    sin += Math.sin(angle) * w;
    cos += Math.cos(angle) * w;
    weight += w;
  }
  if (weight === 0 || Math.hypot(sin, cos) < 1e-6) return null;
  return ((Math.atan2(sin, cos) / (2 * Math.PI)) % 1 + 1) % 1;
}

/** A normally distributed number of spread 1 (Box–Muller). */
const gaussian = (random: () => number): number => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());

const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] * (1 - t) + b[0] * t, a[1] * (1 - t) + b[1] * t, a[2] * (1 - t) + b[2] * t];

/** How far vellum of a picked colour lightens behind the head, and how much of the colour is left at its rim: about that colour in all. */
const GLOW = 0.1;
const RIM = 0.88;

/** The colours of vellum in a picked `colour`. */
const vellumOfColour = (colour: Rgb): VellumColours => ({ inner: mix(colour, [1, 1, 1], GLOW), outer: mix([0, 0, 0], colour, RIM) });

/** The vellum's colours behind the head and at the rim, tinted toward `hue`. */
function vellumColours(hue: number | null, tint = TINT): VellumColours {
  if (hue === null) return { inner: CREAM, outer: TAN };
  return { inner: mix(CREAM, hsvToRgb(hue, 0.16, 0.965), tint), outer: mix(TAN, hsvToRgb(hue, 0.3, 0.84), tint) };
}

/**
 * Fills a `size` square of RGBA bytes with opaque vellum: tinted toward a hue
 * (`dye` a number, or null for its own tone), light or deep enough to stand
 * apart from art of mean lightness `subject` (OKLab L; null where unknown), or
 * in the colour someone picked for it, just as it is.
 */
export function paintVellum(size: number, dye: number | null | Rgb, seed: string, subject: number | null = null, tint = TINT): Uint8ClampedArray<ArrayBuffer> {
  const { inner, outer } = typeof dye === 'number' || dye === null ? withContrast(vellumColours(dye, tint), subject) : vellumOfColour(dye);
  const texture = vellumTexture(size, seed);
  const random = seededRandom(`${seed}:dither`);
  const pixels = new Uint8ClampedArray(new ArrayBuffer(size * size * 4));
  const span = Math.max(1, size - 1);
  for (let y = 0; y < size; y++) {
    const v = y / span;
    for (let x = 0; x < size; x++) {
      const t = Math.min(1, Math.hypot(x / span - LIGHT.x, v - LIGHT.y) / 0.75) ** 1.4;
      const grain = texture[y * size + x]!;
      const index = (y * size + x) * 4;
      for (let channel = 0; channel < 3; channel++) {
        pixels[index + channel] = Math.round(((inner[channel]! * (1 - t) + outer[channel]! * t) * grain + gaussian(random) * DITHER) * 255);
      }
      pixels[index + 3] = 255;
    }
  }
  return pixels;
}
