import { describe, expect, it } from 'vitest';
import { shadeLeft } from '../../../src/app/pixi/token-renderer/look/depth/paintedShade';

const SIDE = 128;
const PAPER = [205, 200, 190] as const;
const STRENGTH = 0.4;

/** RGBA cells coloured by `at`. */
const cells = (at: (x: number, y: number) => readonly [number, number, number, number]): Uint8ClampedArray =>
  Uint8ClampedArray.from({ length: SIDE * SIDE * 4 }, (_, i) => at((i >> 2) % SIDE, Math.floor((i >> 2) / SIDE))[i & 3]!);

/** The share of a unit step's far side a Gaussian of `sigma` lets in `d` past the step. */
const spread = (d: number, sigma: number): number => 1 / (1 + Math.exp((1.7 * d) / sigma));
/** Art over the left half, whose edge both painted shadows fall past. */
const art = cells((x) => [0, 0, 0, x < SIDE / 2 ? 255 : 0]);
/** What `frameBackdrop.ts` leaves of the paper right of that edge: a soft shadow and a close one. */
const leftOf = (x: number, strength: number): number => (1 - strength * spread(x + 0.5 - SIDE / 2, (16 / 768) * SIDE)) * (1 - 0.18 * spread(x + 0.5 - SIDE / 2, (6 / 768) * SIDE));
const vellum = (strength: number): Uint8ClampedArray => cells((x) => [...PAPER.map((channel) => channel * leftOf(x, strength)), 255] as unknown as [number, number, number, number]);

describe('the shadow painted on a background', () => {
  it('is measured, so what it took from the paper can be given back', () => {
    const shade = shadeLeft(vellum(STRENGTH), art)!;
    const middle = SIDE / 2;
    for (const x of [middle - 20, middle - 3, middle, middle + 3, middle + 20]) expect(shade.left[middle * SIDE + x]!).toBeCloseTo(leftOf(x, STRENGTH), 1);
    expect(shade.paper).toBeCloseTo((0.2126 * PAPER[0] + 0.7152 * PAPER[1] + 0.0722 * PAPER[2]) / 255, 1);
  });

  it('is measured on a background that is no square by the shares of its longer side it was painted in', () => {
    // Half as wide as high: the same edge falls over twice as many cells across.
    const wide = (x: number): number => (1 - STRENGTH * spread(x + 0.5 - SIDE / 2, 2 * (16 / 768) * SIDE)) * (1 - 0.18 * spread(x + 0.5 - SIDE / 2, 2 * (6 / 768) * SIDE));
    const narrow = cells((x) => [...PAPER.map((channel) => channel * wide(x)), 255] as unknown as [number, number, number, number]);
    const shade = shadeLeft(narrow, art, [0.5, 1])!;
    for (const x of [44, 58, 64, 70, 84]) expect(Math.abs(shade.left[64 * SIDE + x]! - wide(x))).toBeLessThan(0.02);
  });

  it('is none on clean paper, on a picture of its own, or where light lies under the art', () => {
    expect(shadeLeft(cells(() => [...PAPER, 255]), art)).toBeNull();
    expect(shadeLeft(cells((x, y) => [(x * 37 + y * 91) % 255, (x * 13) % 255, (y * 29) % 255, 255]), art)).toBeNull();
    expect(shadeLeft(cells((x) => { const v = 255 - 200 * leftOf(x, STRENGTH); return [v, v, v, 255]; }), art)).toBeNull();
  });
});
