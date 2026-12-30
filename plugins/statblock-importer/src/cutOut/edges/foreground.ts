import { expand } from './expand';
import { halve } from './preparePicture';
import type { PreparedEdgePicture } from './edgeTypes';

/** Optional half-resolution smooth ground color anchor used to eliminate halos on paper/white grounds. */
export interface BackgroundAnchor {
  readonly r: Float32Array;
  readonly g: Float32Array;
  readonly b: Float32Array;
  readonly weight: number;
}

/**
 * Fast Multi-Level Foreground Estimation (Germer et al. 2020) reusing `prep.pyramid` and `prep.fgScratch`.
 * Preserves lossless original RGB on solid interior pixels (`alpha >= 254/255`), skips transparent
 * pixels, and solves decontaminated straight foreground RGB only on semi-transparent edge pixels.
 */
export function estimateForeground(
  prep: PreparedEdgePicture,
  alpha: Float32Array,
  anchor?: BackgroundAnchor,
): Uint8ClampedArray {
  const { width: w, height: h, rgba, pyramid, fgScratch } = prep;
  const n = w * h;
  const out = new Uint8ClampedArray(n * 4);
  if (n === 0 || pyramid.length === 0) return out;

  const numLevels = pyramid.length;
  for (let li = 0; li < numLevels; li++) {
    const prev = pyramid[li - 1] ?? prep;
    halve(fgScratch[li - 1]?.a ?? alpha, prev.width, prev.height, fgScratch[li]!.a);
  }
  const last = pyramid[numLevels - 1]!;
  const lastBuf = fgScratch[numLevels - 1]!;
  lastBuf.fr.set(last.r);
  lastBuf.fg.set(last.g);
  lastBuf.fb.set(last.b);
  lastBuf.br.set(last.r);
  lastBuf.bg.set(last.g);
  lastBuf.bb.set(last.b);

  const reg = 0.08;
  for (let li = numLevels - 1; li >= 0; li--) {
    const lv = pyramid[li]!;
    const lw = lv.width;
    const lh = lv.height;
    const curBuf = fgScratch[li]!;
    const { fr, fg, fb, br, bg, bb, a: ia } = curBuf;

    if (li < numLevels - 1) {
      const prev = pyramid[li + 1]!;
      const prevBuf = fgScratch[li + 1]!;
      const { width, height } = prev;
      const { fr: pr, fg: pg, fb: pb, br: qr, bg: qg, bb: qb } = prevBuf;
      expand({ width, height, r: pr, g: pg, b: pb }, { width: lw, height: lh, r: fr, g: fg, b: fb });
      expand({ width, height, r: qr, g: qg, b: qb }, { width: lw, height: lh, r: br, g: bg, b: bb });
    }

    const ir = lv.r;
    const ig = lv.g;
    const ib = lv.b;

    // At the finest level only mixed pixels and their immediate ring need an update.
    const inset = li === 0 ? 1 : 0;
    const iters = li === 0 ? 1 : li === 1 ? 3 : 5;
    for (let it = 0; it < iters; it++) {
      for (let y = inset; y < lh - inset; y++) {
        const row = y * lw;
        const rowU = Math.max(y - 1, 0) * lw;
        const rowD = Math.min(y + 1, lh - 1) * lw;
        for (let x = inset; x < lw - inset; x++) {
          const i = row + x;
          const iL = x > 0 ? i - 1 : i;
          const iR = x + 1 < lw ? i + 1 : i;
          const iU = rowU + x;
          const iD = rowD + x;
          const a = ia[i]!;
          if (li === 0 && a <= 0.002 && Math.max(ia[iL]!, ia[iR]!, ia[iU]!, ia[iD]!) <= 0.002) continue;
          if (li === 0 && a >= 0.998 && Math.min(ia[iL]!, ia[iR]!, ia[iU]!, ia[iD]!) >= 0.998) {
            fr[i] = ir[i]!;
            fg[i] = ig[i]!;
            fb[i] = ib[i]!;
            continue;
          }
          const b = 1 - a;
          const mfr = 0.25 * (fr[iL]! + fr[iR]! + fr[iU]! + fr[iD]!);
          const mfg = 0.25 * (fg[iL]! + fg[iR]! + fg[iU]! + fg[iD]!);
          const mfb = 0.25 * (fb[iL]! + fb[iR]! + fb[iU]! + fb[iD]!);
          const mbr = 0.25 * (br[iL]! + br[iR]! + br[iU]! + br[iD]!);
          const mbg = 0.25 * (bg[iL]! + bg[iR]! + bg[iU]! + bg[iD]!);
          const mbb = 0.25 * (bb[iL]! + bb[iR]! + bb[iU]! + bb[iD]!);
          const invD = 1 / (a * a + b * b + reg);
          const ab = a * b;
          const bw = b * b + reg;
          const aw = a * a + reg;
          fr[i] = (a * ir[i]! + bw * mfr - ab * mbr) * invD;
          fg[i] = (a * ig[i]! + bw * mfg - ab * mbg) * invD;
          fb[i] = (a * ib[i]! + bw * mfb - ab * mbb) * invD;
          br[i] = (b * ir[i]! + aw * mbr - ab * mfr) * invD;
          bg[i] = (b * ig[i]! + aw * mbg - ab * mfg) * invD;
          bb[i] = (b * ib[i]! + aw * mbb - ab * mfb) * invD;
        }
      }
    }
  }

  // Exact centered half-resolution lookup: full pixel 2k lies at k - 0.25, 2k+1 at k + 0.25.
  const { fr, fg, fb, br, bg, bb } = fgScratch[0]!;
  const src32 = new Uint32Array(rgba.buffer, rgba.byteOffset, n);
  const dst32 = new Uint32Array(out.buffer, out.byteOffset, n);
  const sw = pyramid[0]!.width;
  const sh = pyramid[0]!.height;
  const regFull = 0.045;
  const kw = anchor ? anchor.weight : 0;
  const ikw = 1 - kw;

  for (let y = 0; y < h; y++) {
    const row = y * w;
    const hy = (y >> 1) < sh ? y >> 1 : sh - 1;
    const yNb = (y & 1) === 0 ? (hy > 0 ? hy - 1 : 0) : (hy + 1 < sh ? hy + 1 : sh - 1);
    const rMain = hy * sw;
    const rNb = yNb * sw;
    for (let x = 0; x < w; x++) {
      const i = row + x;
      const a = alpha[i]!;
      if (a <= 0.002) continue;
      if (a >= 0.994) {
        dst32[i] = src32[i]! | 0xff000000;
        continue;
      }
      const a8 = (a * 255 + 0.5) | 0;
      if (a8 <= 0) continue;

      const hx = (x >> 1) < sw ? x >> 1 : sw - 1;
      const xNb = (x & 1) === 0 ? (hx > 0 ? hx - 1 : 0) : (hx + 1 < sw ? hx + 1 : sw - 1);
      const i00 = rMain + hx;
      const i01 = rMain + xNb;
      const i10 = rNb + hx;
      const i11 = rNb + xNb;

      const mfr = 0.5625 * fr[i00]! + 0.1875 * (fr[i01]! + fr[i10]!) + 0.0625 * fr[i11]!;
      const mfg = 0.5625 * fg[i00]! + 0.1875 * (fg[i01]! + fg[i10]!) + 0.0625 * fg[i11]!;
      const mfb = 0.5625 * fb[i00]! + 0.1875 * (fb[i01]! + fb[i10]!) + 0.0625 * fb[i11]!;

      let mbr = 0.5625 * br[i00]! + 0.1875 * (br[i01]! + br[i10]!) + 0.0625 * br[i11]!;
      let mbg = 0.5625 * bg[i00]! + 0.1875 * (bg[i01]! + bg[i10]!) + 0.0625 * bg[i11]!;
      let mbb = 0.5625 * bb[i00]! + 0.1875 * (bb[i01]! + bb[i10]!) + 0.0625 * bb[i11]!;

      if (anchor) {
        const abr = 0.5625 * anchor.r[i00]! + 0.1875 * (anchor.r[i01]! + anchor.r[i10]!) + 0.0625 * anchor.r[i11]!;
        const abg = 0.5625 * anchor.g[i00]! + 0.1875 * (anchor.g[i01]! + anchor.g[i10]!) + 0.0625 * anchor.g[i11]!;
        const abb = 0.5625 * anchor.b[i00]! + 0.1875 * (anchor.b[i01]! + anchor.b[i10]!) + 0.0625 * anchor.b[i11]!;
        mbr = ikw * mbr + kw * abr;
        mbg = ikw * mbg + kw * abg;
        mbb = ikw * mbb + kw * abb;
      }

      const p = i << 2;
      const b = 1 - a;
      const invD = 1 / (a * a + regFull);
      const outR = (a * (rgba[p]! - b * mbr) + regFull * mfr) * invD;
      const outG = (a * (rgba[p + 1]! - b * mbg) + regFull * mfg) * invD;
      const outB = (a * (rgba[p + 2]! - b * mbb) + regFull * mfb) * invD;

      out[p] = outR <= 0 ? 0 : outR >= 255 ? 255 : (outR + 0.5) | 0;
      out[p + 1] = outG <= 0 ? 0 : outG >= 255 ? 255 : (outG + 0.5) | 0;
      out[p + 2] = outB <= 0 ? 0 : outB >= 255 ? 255 : (outB + 0.5) | 0;
      out[p + 3] = a8;
    }
  }
  return out;
}
