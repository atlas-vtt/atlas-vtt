import { clamp, lerp } from '../../../../utils/math';

/**
 * How far each part of a figure stands out, worked out from its picture alone: thick parts most, its edge not at all.
 * Pure: RGBA bytes in, one byte of height a cell out.
 */

/** Cells along the longer side: heights are smooth, so more would only cost time. */
export const BODY_SIDE = 64;
/** Rounds of the solver; with this overrelaxation a figure as wide as the picture has settled. */
const ROUNDS = 90;
const OVERRELAXATION = 1.88;
/** A picture with more of its cells opaque than this has no outline of its own: the figure is what differs from the picture's rim. */
const PAINTED = 0.93;

const smoothstep = (from: number, to: number, value: number): number => {
  const t = clamp((value - from) / (to - from), 0, 1);
  return t * t * (3 - 2 * t);
};

/** How high a painted scene without a clear figure rises in its middle. */
const DOME = 0.6;

/** Alpha below this is clear, whatever the figure is made of. */
const CLEAR = 0.06;

/** The alpha most of a figure or a ring has: 1 for most, less for one of slime, mist or glass. */
export function bodyAlpha(rgba: ArrayLike<number>, count: number): number {
  const seen = Array.from({ length: count }, (_, i) => rgba[i * 4 + 3]! / 255).filter((alpha) => alpha > CLEAR).sort((a, b) => a - b);
  return seen[Math.floor(seen.length * 0.75)] ?? 1;
}

/** Where the figure is, 0 to 1. A soft baked shadow, much clearer than the body, is none of it. */
function outline(rgba: Uint8ClampedArray, count: number): { mask: Float32Array; painted: boolean } {
  const mask = new Float32Array(count);
  const whole = bodyAlpha(rgba, count);
  let opaque = 0;
  for (let i = 0; i < count; i++) {
    const alpha = rgba[i * 4 + 3]! / 255;
    mask[i] = smoothstep(0.45 * whole, 0.9 * whole, alpha);
    if (alpha > 0.95) opaque++;
  }
  return { mask, painted: opaque > count * PAINTED };
}

/** The figure of a painted scene: what differs from the colours along the picture's rim, by how plain that rim is. */
function subject(rgba: Uint8ClampedArray, width: number, height: number): { mask: Float32Array; sure: number } {
  const rim: number[] = [];
  for (let i = 0; i < width * height; i++) {
    const x = i % width;
    const y = Math.floor(i / width);
    if (x < 2 || y < 2 || x > width - 3 || y > height - 3) rim.push(i);
  }
  const mean = [0, 1, 2].map((channel) => rim.reduce((sum, i) => sum + rgba[i * 4 + channel]!, 0) / rim.length);
  const away = (i: number): number => Math.hypot(rgba[i * 4]! - mean[0]!, rgba[i * 4 + 1]! - mean[1]!, rgba[i * 4 + 2]! - mean[2]!);
  const spread = rim.reduce((sum, i) => sum + away(i), 0) / rim.length;
  const mask = Float32Array.from({ length: width * height }, (_, i) => smoothstep(spread * 1.3 + 14, spread * 2.2 + 50, away(i)));
  return { mask, sure: 1 - smoothstep(18, 60, spread) };
}

/**
 * Blows the figure up like a cushion: solves ∆u = -4 inside it with u = 0 around it, whose root is a half sphere over a
 * disc. A figure the picture's edge cuts off goes on past it, so its cut side stays high.
 */
function inflate(mask: Float32Array, width: number, height: number): Float32Array {
  const u = new Float32Array(width * height);
  const step = 2 / Math.max(width, height);
  const push = 4 * step * step;
  for (let round = 0; round < ROUNDS * 2; round++) {
    for (let y = 0; y < height; y++) {
      for (let x = (y + round) % 2; x < width; x += 2) {
        const i = y * width + x;
        if (mask[i]! < 0.5) continue;
        const left = u[x > 0 ? i - 1 : i + 1]!;
        const right = u[x < width - 1 ? i + 1 : i - 1]!;
        const above = u[y > 0 ? i - width : i + width]!;
        const below = u[y < height - 1 ? i + width : i - width]!;
        u[i] = u[i]! + OVERRELAXATION * ((left + right + above + below + push) / 4 - u[i]!);
      }
    }
  }
  const top = u.reduce((most, value) => Math.max(most, value), 1e-6);
  return u.map((value) => Math.sqrt(Math.max(0, value) / top));
}

/** One pass of a five wide binomial blur along `step` cells (1 across, `width` down), the edge going on past the picture. */
function blurred(field: Float32Array, width: number, height: number, down: boolean): Float32Array {
  const out = new Float32Array(field.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const at = (by: number): number => (down ? field[clamp(y + by, 0, height - 1) * width + x]! : field[y * width + clamp(x + by, 0, width - 1)]!);
      out[y * width + x] = (at(-2) + 4 * at(-1) + 6 * at(0) + 4 * at(1) + at(2)) / 16;
    }
  }
  return out;
}

/** Blurs until no slope is left that the parallax could fold (`depthShader.ts`): an error in a height then bends the art a little and never tears it. */
function smooth(field: Float32Array, width: number, height: number): Float32Array {
  let out = field;
  for (let pass = 0; pass < 4; pass++) out = blurred(blurred(out, width, height, false), width, height, true);
  return out;
}

/** How far the picture stands out, a byte a cell. A painted scene whose rim says little of what is its figure rises gently toward its middle. */
export function bodyHeights(rgba: Uint8ClampedArray, width: number, height: number): Uint8Array {
  const { mask, painted } = outline(rgba, width * height);
  const figure = painted ? subject(rgba, width, height) : { mask, sure: 1 };
  const body = smooth(inflate(figure.mask, width, height), width, height);
  const strength = lerp(0.35, 1, figure.sure);
  // Most such pictures are portraits: what is in their middle stands nearer than their corners.
  const dome = (i: number): number => {
    const [x, y] = [((i % width) + 0.5) / width - 0.5, (Math.floor(i / width) + 0.5) / height - 0.5];
    return DOME * (1 - figure.sure) * Math.max(0, 1 - 4 * (x * x + y * y));
  };
  return Uint8Array.from(body, (value, i) => Math.round(clamp(Math.max(value * strength, dome(i)), 0, 1) * 255));
}
