import { clamp } from '../../../../utils/math';
import { blur } from './blur';
import { eased } from './lightEdge';

/**
 * The form of a ring read from nothing but its picture, in the terms of the reliefs the rings of Atlas come with
 * (`builtInRings.ts`): red and green the way each place faces, blue how much light is painted on it.
 *
 * Three things are read. Its body is round between its outlines, whatever their course. Its small forms lie as deep as
 * they are dark. And the light painted on it: where the brightness follows the way the body faces, the ring was painted
 * lit from there, and that light is to be taken out before a scene's is put in; one painted evenly has none.
 */

/** Cells along the form's longer side. */
export const FORM_SIDE = 256;
/** How far the body leans at its outlines, 1 for upright, and by how much of its band's width that is rounded. */
const BODY = { lean: 0.68, round: 0.26 } as const;
/** How the dark of a small place counts as depth: how strongly, how wide a place counts as small (cells), and how far it leans at most. */
const GRAIN = { deep: 1.5, wide: 4, lean: 0.55 } as const;
/** Painted light is believed from where it explains this much of the light and dark (`from`), wholly from `to` on, and is at most `most` of what a flat place has. */
const PAINTED = { from: 0.06, to: 0.3, most: 0.75 } as const;

/** How wide the band of a ring is, in cells: a round one of as much area around the same opening. */
function bandOf(area: number, opening: number): number {
  return Math.sqrt(area / Math.PI + opening * opening) - opening;
}

/** What the form says far from the ring: up, and no light painted. */
const NOWHERE = [128, 128, 153, 255] as const;

/** `value` within 0 to 255, for -1 to 1. */
const byte = (value: number): number => Math.round((value * 0.5 + 0.5) * 255);

/** `field` averaged over the cells `weight` counts, as a blur of `sigma` cells: `spread` is `weight` blurred alike. */
function meanOf(field: Float32Array, weight: Float32Array, spread: Float32Array, scratch: Float32Array, width: number, height: number, sigma: number): Float32Array {
  const sum = field.map((value, i) => value * weight[i]!);
  blur(sum, scratch, width, height, sigma);
  for (let i = 0; i < sum.length; i++) sum[i] = sum[i]! / Math.max(spread[i]!, 1e-3);
  return sum;
}

/** The light painted on the ring, as `x` and `y` of how much brighter a place is by the way it faces; both 0 where it is painted evenly. */
function paintedLight(tone: Float32Array, weight: Float32Array, faceX: Float32Array, faceY: Float32Array): { x: number; y: number } {
  let [all, tones, xs, ys, xx, xy, yy, xt, yt, tt] = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (let i = 0; i < tone.length; i++) {
    const w = weight[i]!;
    if (w < 0.5) continue;
    const t = tone[i]!;
    const x = faceX[i]!;
    const y = faceY[i]!;
    all += w; tones += w * t; xs += w * x; ys += w * y;
    xx += w * x * x; xy += w * x * y; yy += w * y * y; xt += w * x * t; yt += w * y * t; tt += w * t * t;
  }
  const mean = tones / Math.max(all, 1);
  if (mean < 1e-3) return { x: 0, y: 0 };
  const [cxx, cxy, cyy] = [xx - (xs * xs) / all, xy - (xs * ys) / all, yy - (ys * ys) / all];
  const [cxt, cyt, ctt] = [xt - (xs * tones) / all, yt - (ys * tones) / all, tt - (tones * tones) / all];
  const det = cxx * cyy - cxy * cxy;
  // A ring of one tone has no light to explain.
  if (det < 1e-6 || ctt < 1e-4 * all * mean * mean) return { x: 0, y: 0 };
  const [x, y] = [(cxt * cyy - cyt * cxy) / det, (cyt * cxx - cxt * cxy) / det];
  const explained = (x * cxt + y * cyt) / ctt;
  const believed = eased((explained - PAINTED.from) / (PAINTED.to - PAINTED.from));
  const strength = Math.hypot(x, y) / mean;
  const held = (believed * Math.min(strength, PAINTED.most / BODY.lean)) / Math.max(strength, 1e-6) / mean;
  return { x: x * held, y: y * held };
}

/**
 * The form of a ring from `rgba`, its picture on `width` × `height` cells, four bytes a cell. `opening` is the radius of
 * its opening in cells. Of a ring that `moves` only the body is read: the next frame has other small forms.
 */
export function ringForm(rgba: ArrayLike<number>, width: number, height: number, opening: number, moves = false): Uint8Array {
  const cells = width * height;
  const [cover, tone, scratch] = [new Float32Array(cells), new Float32Array(cells), new Float32Array(cells)];
  let area = 0;
  for (let i = 0; i < cells; i++) {
    cover[i] = rgba[i * 4 + 3]! / 255;
   
    tone[i] = (0.2126 * rgba[i * 4]! + 0.7152 * rgba[i * 4 + 1]! + 0.0722 * rgba[i * 4 + 2]!) / 255;
    area += cover[i]!;
  }
  const sigma = Math.max(1.5, BODY.round * bandOf(area, opening));
  // A ring fills its picture, and what is blurred past the picture's end comes back in part.
  const pad = Math.ceil(2.5 * sigma);
  const wide = width + 2 * pad;
  const body = new Float32Array(wide * (height + 2 * pad));
  for (let y = 0; y < height; y++) body.set(cover.subarray(y * width, (y + 1) * width), (y + pad) * wide + pad);
  blur(body, new Float32Array(body.length), wide, height + 2 * pad, sigma);
  // The edge of a half plane blurred by `sigma` rises by 1 / (sigma √2π) a cell there: full lean.
  const steep = BODY.lean * sigma * Math.sqrt(2 * Math.PI);
  const [faceX, faceY] = [new Float32Array(cells), new Float32Array(cells)];
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = y * width + x;
    const b = (y + pad) * wide + x + pad;
    const fx = ((body[b - 1]! - body[b + 1]!) / 2) * steep;
    const fy = ((body[b - wide]! - body[b + wide]!) / 2) * steep;
    // In a corner between two outlines it would lean further still.
    const most = Math.max(1, Math.sqrt(fx * fx + fy * fy) / BODY.lean);
    faceX[i] = fx / most;
    faceY[i] = fy / most;
  }

  const painted = moves ? { x: 0, y: 0 } : paintedLight(tone, cover, faceX, faceY);
  const light = (i: number): number => clamp(1 + painted.x * faceX[i]! + painted.y * faceY[i]!, 0.2, 2.2);
  // How much of the ring is near: its smaller copies and its edge read a little past it.
  const spread = cover.slice();
  blur(spread, scratch, width, height, GRAIN.wide);
  if (!moves) {
    for (let i = 0; i < cells; i++) tone[i] = tone[i]! / light(i);
    const around = meanOf(tone, cover, spread, scratch, width, height, GRAIN.wide);
    for (let i = 0; i < cells; i++) tone[i] = clamp(tone[i]! / Math.max(around[i]!, 0.02) - 1, -0.7, 0.7) * cover[i]!;
    blur(tone, scratch, width, height, 0.7);
  }

  const out = new Uint8Array(cells * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = y * width + x;
    if (spread[i]! < 0.002) {
      out.set(NOWHERE, i * 4);
      continue;
    }
    let leanX = 0;
    let leanY = 0;
    // At its very outline the picture ends, which is no crack.
    const inward = !moves && x > 0 && y > 0 && x < width - 1 && y < height - 1;
    if (inward && Math.min(cover[i - 1]!, cover[i + 1]!, cover[i - width]!, cover[i + width]!) > 0.9) {
      const deep = GRAIN.deep / 2;
      leanX = Math.tanh(((tone[i - 1]! - tone[i + 1]!) * deep) / GRAIN.lean) * GRAIN.lean;
      leanY = Math.tanh(((tone[i - width]! - tone[i + width]!) * deep) / GRAIN.lean) * GRAIN.lean;
    }
    const up = Math.sqrt(1 - faceX[i]! * faceX[i]! - faceY[i]! * faceY[i]!);
    const sx = faceX[i]! / up + leanX;
    const sy = faceY[i]! / up + leanY;
    const long = Math.sqrt(1 + sx * sx + sy * sy);
    out[i * 4] = byte(sx / long);
    out[i * 4 + 1] = byte(sy / long);
    out[i * 4 + 2] = Math.round(((Math.log2(light(i)) + 3) / 5) * 255);
    out[i * 4 + 3] = 255;
  }
  return out;
}
