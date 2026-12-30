import { clamp } from '../../../../utils/math';
import { blur } from './blur';
import { bodyAlpha } from './bodyHeights';
import { eased } from './lightEdge';

/**
 * The form of a ring read from nothing but its picture, in the terms of the reliefs the rings of Atlas come with
 * (`builtInRings.ts`): red and green the way each place faces, blue how much light is painted on it.
 *
 * Three things are read. Its body is round between its outlines, whatever their course. Its small forms lie as deep as
 * they are dark; flames and a glow around it have none. And the light painted on it: where the brightness follows the way the body faces, the ring was painted
 * lit from there, and that light is to be taken out before a scene's is put in; one painted evenly has none.
 */

/** Cells along the form's longer side. */
export const FORM_SIDE = 256;
/** How far the body leans at its outlines, 1 for upright, and by how much of its band's width that is rounded. */
const BODY = { lean: 0.68, round: 0.26 } as const;
/** From how much of the ring's own alpha on a place has a form, and has it wholly: glass is not as clear everywhere. */
const SOLID = { from: 0.45, to: 0.7 } as const;
/** How much alpha changes a cell where an outline is soft (`from`), and where it is crisp (`to`). */
const CRISP = { from: 0.05, to: 0.2 } as const;
/** How the dark of a small place counts as depth: how strongly, how wide a place counts as small (cells), and how far it leans at most. */
const GRAIN = { deep: 1.5, wide: 4, lean: 0.55 } as const;
/**
 * Painted light is believed from where it explains this much of the light and dark (`from`), wholly from `to` on; where the
 * outer and the inner walls tell of it `alike`, the weaker by the stronger, and `along` one way (a cosine). It is at most
 * `most` of what a flat place has.
 */
const PAINTED = { from: 0.05, to: 0.25, alike: 0.5, along: 0.8, most: 0.75 } as const;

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

/** How crisp the outlines about each place are, 0 to 1: smoke that thins out has no wall that would lean. */
function crispness(cover: Float32Array, scratch: Float32Array, width: number, height: number, sigma: number): Float32Array {
  const [steps, squares] = [new Float32Array(cover.length), new Float32Array(cover.length)];
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = y * width + x;
    const across = (x > 0 ? cover[i - 1]! : 0) - (x < width - 1 ? cover[i + 1]! : 0);
    const down = (y > 0 ? cover[i - width]! : 0) - (y < height - 1 ? cover[i + width]! : 0);
    const square = (across * across + down * down) / 4;
    squares[i] = square;
    steps[i] = Math.sqrt(square);
  }
  blur(steps, scratch, width, height, sigma);
  blur(squares, scratch, width, height, sigma);
  for (let i = 0; i < steps.length; i++) steps[i] = steps[i]! > 1e-5 ? eased((squares[i]! / steps[i]! - CRISP.from) / (CRISP.to - CRISP.from)) : 0;
  return steps;
}

/** The light painted on a ring: how much brighter a place is by the way it faces, along x and y; 0 where it is painted evenly. */
export interface PaintedLight { readonly x: number; readonly y: number }
const EVEN: PaintedLight = { x: 0, y: 0 };

/** What the tones of some places say of the light on them, by the way each faces: added up, then solved for. */
class LightFit {
  private all = 0;
  private tones = 0;
  private xs = 0;
  private ys = 0;
  private xx = 0;
  private xy = 0;
  private yy = 0;
  private xt = 0;
  private yt = 0;
  private tt = 0;

  add(weight: number, tone: number, x: number, y: number): void {
    this.all += weight;
    this.tones += weight * tone;
    this.xs += weight * x;
    this.ys += weight * y;
    this.xx += weight * x * x;
    this.xy += weight * x * y;
    this.yy += weight * y * y;
    this.xt += weight * x * tone;
    this.yt += weight * y * tone;
    this.tt += weight * tone * tone;
  }

  /** The light by the mean tone, and how much of the light and dark it explains. */
  solve(): PaintedLight & { readonly explained: number } {
    const { all, tones, xs, ys } = this;
    const mean = tones / Math.max(all, 1);
    const [xx, xy, yy] = [this.xx - (xs * xs) / all, this.xy - (xs * ys) / all, this.yy - (ys * ys) / all];
    const [xt, yt, tt] = [this.xt - (xs * tones) / all, this.yt - (ys * tones) / all, this.tt - (tones * tones) / all];
    const det = xx * yy - xy * xy;
    // One tone has no light to explain, and too few places say nothing.
    if (!(all > 20 && mean > 1e-3 && det > 1e-6 && tt > 1e-4 * all * mean * mean)) return { ...EVEN, explained: 0 };
    const [x, y] = [(xt * yy - yt * xy) / det, (yt * xx - xt * xy) / det];
    return { x: x / mean, y: y / mean, explained: (x * xt + y * yt) / tt };
  }
}

/**
 * The light painted on the ring. Its outer walls and its inner ones face opposite ways, and a painted light is on both:
 * one that only one of them shows is an ornament, a gem or a bright crest on one side.
 */
function paintedLight(tone: Float32Array, weight: Float32Array, faceX: Float32Array, faceY: Float32Array, width: number): PaintedLight {
  const [outer, inner] = [new LightFit(), new LightFit()];
  const [midX, midY] = [(width - 1) / 2, (tone.length / width - 1) / 2];
  for (let i = 0; i < tone.length; i++) {
    const w = weight[i]!;
    if (w < 0.5) continue;
    const x = faceX[i]!;
    const y = faceY[i]!;
    const outward = x * ((i % width) - midX) + y * (Math.floor(i / width) - midY) > 0;
    (outward ? outer : inner).add(w, tone[i]!, x, y);
  }
  const [a, b] = [outer.solve(), inner.solve()];
  const [longA, longB] = [Math.hypot(a.x, a.y), Math.hypot(b.x, b.y)];
  if (Math.min(longA, longB) < 1e-3) return EVEN;
  const alike = eased((Math.min(longA, longB) / Math.max(longA, longB)) / PAINTED.alike) * eased((a.x * b.x + a.y * b.y) / (longA * longB) / PAINTED.along);
  const believed = alike * eased((Math.min(a.explained, b.explained) - PAINTED.from) / (PAINTED.to - PAINTED.from));
  const [x, y] = [(a.x + b.x) / 2, (a.y + b.y) / 2];
  const held = believed * Math.min(1, PAINTED.most / BODY.lean / Math.max(Math.hypot(x, y), 1e-6));
  return { x: x * held, y: y * held };
}

/** The form of a ring (`uRelief` in `ringGlsl.ts`): four bytes a cell, and the light its picture was painted in. */
export interface RingForm {
  readonly cells: Uint8Array;
  readonly painted: PaintedLight;
}

/**
 * The form of a ring from `rgba`, its picture on `width` × `height` cells, four bytes a cell. `opening` is the radius of
 * its opening in cells. Of a ring that `moves` only the body is read: the next frame has other small forms.
 */
export function ringForm(rgba: ArrayLike<number>, width: number, height: number, opening: number, moves = false): RingForm {
  const cells = width * height;
  const [cover, tone, scratch] = [new Float32Array(cells), new Float32Array(cells), new Float32Array(cells)];
  // A ring of glass is as round as one of wood.
  const solid = Math.max(0.2, bodyAlpha(rgba, cells)) * 255;
  let area = 0;
  for (let i = 0; i < cells; i++) {
    cover[i] = Math.min(1, rgba[i * 4 + 3]! / solid);
    tone[i] = (0.2126 * rgba[i * 4]! + 0.7152 * rgba[i * 4 + 1]! + 0.0722 * rgba[i * 4 + 2]!) / 255;
    area += cover[i]!;
  }
  // Flames and a glow round the ring have no form: only what lies on its solid part or right at its edge has one.
  const formed = cover.map((value) => eased((value - SOLID.from) / (SOLID.to - SOLID.from)));
  blur(formed, scratch, width, height, 1.3);
  const sigma = Math.max(1.5, BODY.round * bandOf(area, opening));
  // A ring fills its picture, and what is blurred past the picture's end comes back in part.
  const pad = Math.ceil(2.5 * sigma);
  const wide = width + 2 * pad;
  const body = new Float32Array(wide * (height + 2 * pad));
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = y * width + x;
    body[(y + pad) * wide + x + pad] = cover[i]! * Math.min(1, 4 * formed[i]!);
  }
  blur(body, new Float32Array(body.length), wide, height + 2 * pad, sigma);
  const crisp = crispness(cover, scratch, width, height, sigma);
  // The edge of a half plane blurred by `sigma` rises by 1 / (sigma √2π) a cell there: full lean.
  const steep = BODY.lean * sigma * Math.sqrt(2 * Math.PI);
  const [faceX, faceY] = [new Float32Array(cells), new Float32Array(cells)];
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = y * width + x;
    const b = (y + pad) * wide + x + pad;
    const fx = ((body[b - 1]! - body[b + 1]!) / 2) * steep;
    const fy = ((body[b - wide]! - body[b + wide]!) / 2) * steep;
    // In a corner between two outlines it would lean further still.
    const held = (crisp[i]! * Math.min(1, 4 * formed[i]!)) / Math.max(1, Math.sqrt(fx * fx + fy * fy) / BODY.lean);
    faceX[i] = fx * held;
    faceY[i] = fy * held;
  }

  const painted = moves ? EVEN : paintedLight(tone, cover, faceX, faceY, width);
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
  return { cells: out, painted };
}
