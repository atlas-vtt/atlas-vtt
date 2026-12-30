import { cutFromPaper } from '../../../src/cutOut/edges';
import { ground } from '../../../src/cutOut/page/ground';
import type { RenderedImage } from '../../../src/source/pdfTypes';
import type { Mask } from '../../../src/cutOut/cutOut';

export function placedFigure(bare: RenderedImage, seen: Mask | null = null) {
  const { known } = ground(bare, bare, [0, 0, bare.width, bare.height], true);
  const figure = cutFromPaper(bare, known, seen);
  if (!figure) throw new Error('Expected a figure on paper');
  return { ...figure, known };
}

export type Rgb = readonly [number, number, number];

/** Synthetic RGBA canvas for deterministic edge-settling unit tests. */
export interface SyntheticScene {
  readonly width: number;
  readonly height: number;
  readonly bare: RenderedImage;
  readonly truth: RenderedImage;
}

/** Deterministic pseudo-random generator (mulberry32) so tests never depend on Math.random. */
export function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Composites straight-alpha `truth` over a pixel-wise `background(x, y)` to build `bare`. */
export function compositeOver(
  width: number,
  height: number,
  truthRgba: Uint8ClampedArray,
  background: (x: number, y: number) => Rgb,
): SyntheticScene {
  const bareRgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const a = truthRgba[i + 3]! / 255;
      const [br, bg, bb] = background(x, y);
      bareRgba[i] = Math.round(truthRgba[i]! * a + br * (1 - a));
      bareRgba[i + 1] = Math.round(truthRgba[i + 1]! * a + bg * (1 - a));
      bareRgba[i + 2] = Math.round(truthRgba[i + 2]! * a + bb * (1 - a));
      bareRgba[i + 3] = 255;
    }
  }
  return {
    width,
    height,
    bare: { width, height, rgba: bareRgba },
    truth: { width, height, rgba: truthRgba },
  };
}

/** Creates an open `known` mask (128 everywhere). */
export function openKnown(width: number, height: number): Mask {
  return { width, height, data: new Uint8Array(width * height).fill(128) };
}

/** Builds a coarse shifted/blurred `likely` mask from truth alpha (simulating a ~256px model). */
export function coarsenMask(
  truthRgba: Uint8ClampedArray,
  width: number,
  height: number,
  shiftX: number,
  shiftY: number,
  blurRadius: number,
): Mask {
  const n = width * height;
  const shifted = new Float32Array(n);
  for (let y = 0; y < height; y++) {
    const sy = Math.max(0, Math.min(height - 1, y - shiftY));
    for (let x = 0; x < width; x++) {
      const sx = Math.max(0, Math.min(width - 1, x - shiftX));
      shifted[y * width + x] = truthRgba[(sy * width + sx) * 4 + 3]!;
    }
  }
  const tmp = new Float32Array(n);
  const out = new Uint8Array(n);
  const r = Math.max(1, blurRadius);
  const diam = 2 * r + 1;
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      let sum = 0;
      for (let dx = -r; dx <= r; dx++) {
        const cx = Math.max(0, Math.min(width - 1, x + dx));
        sum += shifted[row + cx]!;
      }
      tmp[row + x] = sum / diam;
    }
  }
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let sum = 0;
      for (let dy = -r; dy <= r; dy++) {
        const cy = Math.max(0, Math.min(height - 1, y + dy));
        sum += tmp[cy * width + x]!;
      }
      out[y * width + x] = Math.round(sum / diam);
    }
  }
  return { width, height, data: out };
}

/** Computes mean composite RGB error over a test backdrop on pixels where truth alpha is in (0, 255). */
export function edgeHaloError(
  settled: RenderedImage,
  truth: RenderedImage,
  backdrop: Rgb,
): number {
  const n = truth.width * truth.height;
  let sum = 0;
  let count = 0;
  for (let i = 0; i < n; i++) {
    const p = i * 4;
    const ta = truth.rgba[p + 3]! / 255;
    if (ta <= 0.02 || ta >= 0.98) continue;
    const oa = settled.rgba[p + 3]! / 255;
    for (let c = 0; c < 3; c++) {
      const tc = truth.rgba[p + c]! * ta + backdrop[c]! * (1 - ta);
      const oc = settled.rgba[p + c]! * oa + backdrop[c]! * (1 - oa);
      sum += Math.abs(tc - oc);
    }
    count += 3;
  }
  return count > 0 ? sum / count : 0;
}
