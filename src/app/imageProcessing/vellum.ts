/**
 * The vellum a token's art stands on (the approved token look): a warm
 * gradient, lighter behind the head, tinted toward the art's own hue, with a
 * faint calfskin texture of milky clouds, soft streaks and pores. Pure: it
 * fills a pixel buffer, so it runs in a worker and in tests alike, and a seed
 * gives every token its own piece of skin, the same each time.
 */

import type { Rgb } from './oklab';
import { withContrast, type VellumColours } from './vellumContrast';

const CREAM: Rgb = [246 / 255, 239 / 255, 224 / 255];
const TAN: Rgb = [222 / 255, 207 / 255, 178 / 255];
/** How far the vellum moves toward the art's hue. */
const TINT = 0.9;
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

const smooth = (t: number): number => t * t * (3 - 2 * t);

/** Value noise of `cells` × `cells` random values, read smoothly at (x, y) in [0, 1]. */
function valueNoise(random: () => number, cells: number): (x: number, y: number) => number {
  const side = cells + 1;
  const grid = Float32Array.from({ length: side * side }, random);
  return (x, y) => {
    const gx = Math.min(Math.max(x, 0), 1) * cells;
    const gy = Math.min(Math.max(y, 0), 1) * cells;
    const x0 = Math.min(Math.floor(gx), cells - 1);
    const y0 = Math.min(Math.floor(gy), cells - 1);
    const fx = smooth(gx - x0);
    const fy = smooth(gy - y0);
    const at = (cx: number, cy: number): number => grid[cy * side + cx] ?? 0;
    const top = at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx;
    const bottom = at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx;
    return top * (1 - fy) + bottom * fy;
  };
}

/** Octaves of value noise, each twice as fine and half as strong; in [0, 1]. */
function fractalNoise(random: () => number, base: number, octaves = 5): (x: number, y: number) => number {
  const layers = Array.from({ length: octaves }, (_, octave) => valueNoise(random, base * 2 ** octave));
  const norm = layers.reduce((sum, _, octave) => sum + 0.5 ** octave, 0);
  return (x, y) => layers.reduce((sum, layer, octave) => sum + layer(x, y) * 0.5 ** octave, 0) / norm;
}

/** `values` moved to mean 0 and spread 1. */
function normalised(values: Float32Array): Float32Array {
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length;
  const spread = Math.sqrt(variance) || 1;
  return values.map((value) => (value - mean) / spread);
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
/** Streaks are softened by a blur of this share of the skin's width. */
const STREAK_BLUR = 1 / 256;
/** Pores are about this many across a token at most: grain the size of the bake's, never coarser than a pixel and a half. */
const PORE_CELLS = 400;

/** `values` (a `side` square) blurred by about `sigma` cells: three box blurs along each axis, edges clamped. */
function blurred(values: Float32Array, side: number, sigma: number): Float32Array {
  const radius = Math.round((Math.sqrt(4 * sigma * sigma + 1) - 1) / 2);
  if (radius < 1) return values;
  let current = values;
  const pass = (source: Float32Array, horizontal: boolean): Float32Array => {
    const result = new Float32Array(source.length);
    const at = (line: number, step: number): number => {
      const clamped = Math.min(side - 1, Math.max(0, step));
      return source[horizontal ? line * side + clamped : clamped * side + line] ?? 0;
    };
    for (let line = 0; line < side; line++) {
      for (let step = 0; step < side; step++) {
        let sum = 0;
        for (let offset = -radius; offset <= radius; offset++) sum += at(line, step + offset);
        result[horizontal ? line * side + step : step * side + line] = sum / (2 * radius + 1);
      }
    }
    return result;
  };
  for (let round = 0; round < 3; round++) current = pass(pass(current, true), false);
  return current;
}

/** Reads a `side` square field smoothly at (u, v) in [0, 1]. */
function sampler(field: Float32Array, side: number): (u: number, v: number) => number {
  return (u, v) => {
    const gx = u * (side - 1);
    const gy = v * (side - 1);
    const x0 = Math.min(Math.floor(gx), Math.max(0, side - 2));
    const y0 = Math.min(Math.floor(gy), Math.max(0, side - 2));
    const x1 = Math.min(x0 + 1, side - 1);
    const y1 = Math.min(y0 + 1, side - 1);
    const fx = gx - x0;
    const fy = gy - y0;
    const at = (x: number, y: number): number => field[y * side + x] ?? 0;
    return (at(x0, y0) * (1 - fx) + at(x1, y0) * fx) * (1 - fy) + (at(x0, y1) * (1 - fx) + at(x1, y1) * fx) * fy;
  };
}

/** The whole skin's clouds and soft streaks on a `side` grid, each moved to mean 0 and spread 1. */
function skinFields(random: () => number, side: number): { clouds: Float32Array; streaks: Float32Array } {
  const warpX = fractalNoise(random, 3);
  const warpY = fractalNoise(random, 3);
  const clouds = fractalNoise(random, 3);
  const ridges = fractalNoise(random, 2);
  const cloudGrid = new Float32Array(side * side);
  const streakGrid = new Float32Array(side * side);
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      const u = x / Math.max(1, side - 1);
      const v = y / Math.max(1, side - 1);
      const qx = warpX(u, v) - 0.5;
      const qy = warpY(u, v) - 0.5;
      cloudGrid[y * side + x] = clouds(u + qx * 0.22, v + qy * 0.22);
      streakGrid[y * side + x] = Math.max(0, 1 - Math.abs(ridges(u + qy * 0.35, v + qx * 0.35) * 2 - 1)) ** 7;
    }
  }
  return { clouds: normalised(cloudGrid), streaks: normalised(blurred(streakGrid, side, side * STREAK_BLUR)) };
}

/**
 * The skin's texture as a multiplier around 1 per pixel of a `size` square:
 * clouds read through a warp, so they wander; soft streaks along the ridges of
 * another noise; a fine grain of pores. Each seed shows its own window of its skin.
 */
export function vellumTexture(size: number, seed: string): Float32Array {
  const random = seededRandom(seed);
  const side = Math.min(Math.ceil(size / WINDOW), COARSE);
  const fields = skinFields(random, side);
  const cloud = sampler(fields.clouds, side);
  const streak = sampler(fields.streaks, side);
  const pores = valueNoise(random, Math.max(2, Math.min(PORE_CELLS, Math.round(size / 1.5))));
  const left = random() * (1 - WINDOW);
  const top = random() * (1 - WINDOW);
  const pore = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) pore[y * size + x] = pores(x / Math.max(1, size - 1), y / Math.max(1, size - 1));
  }
  return normalised(pore).map((grain, index) => {
    const u = left + ((index % size) / Math.max(1, size - 1)) * WINDOW;
    const v = top + (Math.floor(index / size) / Math.max(1, size - 1)) * WINDOW;
    return 1 + cloud(u, v) * CLOUDS - Math.max(0, streak(u, v)) * STREAKS + grain * PORES;
  });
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

/** The vellum's colours behind the head and at the rim, tinted toward `hue`. */
function vellumColours(hue: number | null): VellumColours {
  if (hue === null) return { inner: CREAM, outer: TAN };
  return { inner: mix(CREAM, hsvToRgb(hue, 0.16, 0.965), TINT), outer: mix(TAN, hsvToRgb(hue, 0.3, 0.84), TINT) };
}

/**
 * Fills a `size` square of RGBA bytes with opaque vellum tinted toward `hue`,
 * light or deep enough to stand apart from art of mean lightness `subject`
 * (OKLab L; null where unknown).
 */
export function paintVellum(size: number, hue: number | null, seed: string, subject: number | null = null): Uint8ClampedArray<ArrayBuffer> {
  const { inner, outer } = withContrast(vellumColours(hue), subject);
  const texture = vellumTexture(size, seed);
  const random = seededRandom(`${seed}:dither`);
  const pixels = new Uint8ClampedArray(new ArrayBuffer(size * size * 4));
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / Math.max(1, size - 1);
      const v = y / Math.max(1, size - 1);
      const t = Math.min(1, Math.hypot(u - LIGHT.x, v - LIGHT.y) / 0.75) ** 1.4;
      const colour = mix(inner, outer, t);
      const grain = texture[y * size + x] ?? 1;
      const index = (y * size + x) * 4;
      for (let channel = 0; channel < 3; channel++) {
        pixels[index + channel] = Math.round(((colour[channel] ?? 0) * grain + gaussian(random) * DITHER) * 255);
      }
      pixels[index + 3] = 255;
    }
  }
  return pixels;
}
