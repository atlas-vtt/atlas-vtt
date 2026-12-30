import type { PreparedEdgePicture } from './edgeTypes';

/** Optional half-resolution smooth ground color anchor used to eliminate halos on paper/white grounds. */
export interface BackgroundAnchor {
  readonly r: Float32Array;
  readonly g: Float32Array;
  readonly b: Float32Array;
  readonly weight: number;
}

function fillAlphaPyramid(prep: PreparedEdgePicture, alpha: Float32Array): void {
  const { width: w, height: h, pyramid, fgScratch } = prep;
  const numLevels = pyramid.length;
  const l0 = pyramid[0]!;
  const a0 = fgScratch[0]!.a;
  for (let y = 0; y < l0.height; y++) {
    const sy0 = y << 1;
    const sy1 = sy0 + 1 < h ? sy0 + 1 : sy0;
    const r0 = sy0 * w;
    const r1 = sy1 * w;
    const dr = y * l0.width;
    for (let x = 0; x < l0.width; x++) {
      const sx0 = x << 1;
      const sx1 = sx0 + 1 < w ? sx0 + 1 : sx0;
      a0[dr + x] = 0.25 * (alpha[r0 + sx0]! + alpha[r0 + sx1]! + alpha[r1 + sx0]! + alpha[r1 + sx1]!);
    }
  }

  for (let li = 1; li < numLevels; li++) {
    const prevA = fgScratch[li - 1]!.a;
    const pw = pyramid[li - 1]!.width;
    const ph = pyramid[li - 1]!.height;
    const lw = pyramid[li]!.width;
    const lh = pyramid[li]!.height;
    const curA = fgScratch[li]!.a;
    for (let y = 0; y < lh; y++) {
      const sy0 = y << 1;
      const sy1 = sy0 + 1 < ph ? sy0 + 1 : sy0;
      const r0 = sy0 * pw;
      const r1 = sy1 * pw;
      const dr = y * lw;
      for (let x = 0; x < lw; x++) {
        const sx0 = x << 1;
        const sx1 = sx0 + 1 < pw ? sx0 + 1 : sx0;
        curA[dr + x] = 0.25 * (prevA[r0 + sx0]! + prevA[r0 + sx1]! + prevA[r1 + sx0]! + prevA[r1 + sx1]!);
      }
    }
  }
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
  fillAlphaPyramid(prep, alpha);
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
      const pw = prev.width;
      const ph = prev.height;
      const sx = pw / lw;
      const sy = ph / lh;
      const pfr = prevBuf.fr;
      const pfg = prevBuf.fg;
      const pfb = prevBuf.fb;
      const pbr = prevBuf.br;
      const pbg = prevBuf.bg;
      const pbb = prevBuf.bb;
      for (let y = 0; y < lh; y++) {
        const fy = (y + 0.5) * sy - 0.5;
        const y0 = fy <= 0 ? 0 : fy >= ph - 1 ? ph - 1 : fy | 0;
        const y1 = y0 + 1 < ph ? y0 + 1 : ph - 1;
        const wy = fy <= 0 ? 0 : fy >= ph - 1 ? 0 : fy - y0;
        const wy0 = 1 - wy;
        const r0 = y0 * pw;
        const r1 = y1 * pw;
        const dr = y * lw;
        for (let x = 0; x < lw; x++) {
          const fx = (x + 0.5) * sx - 0.5;
          const x0 = fx <= 0 ? 0 : fx >= pw - 1 ? pw - 1 : fx | 0;
          const x1 = x0 + 1 < pw ? x0 + 1 : pw - 1;
          const wx = fx <= 0 ? 0 : fx >= pw - 1 ? 0 : fx - x0;
          const wx0 = 1 - wx;
          const i00 = r0 + x0;
          const i01 = r0 + x1;
          const i10 = r1 + x0;
          const i11 = r1 + x1;
          const w00 = wy0 * wx0;
          const w01 = wy0 * wx;
          const w10 = wy * wx0;
          const w11 = wy * wx;
          const di = dr + x;
          fr[di] = w00 * pfr[i00]! + w01 * pfr[i01]! + w10 * pfr[i10]! + w11 * pfr[i11]!;
          fg[di] = w00 * pfg[i00]! + w01 * pfg[i01]! + w10 * pfg[i10]! + w11 * pfg[i11]!;
          fb[di] = w00 * pfb[i00]! + w01 * pfb[i01]! + w10 * pfb[i10]! + w11 * pfb[i11]!;
          br[di] = w00 * pbr[i00]! + w01 * pbr[i01]! + w10 * pbr[i10]! + w11 * pbr[i11]!;
          bg[di] = w00 * pbg[i00]! + w01 * pbg[i01]! + w10 * pbg[i10]! + w11 * pbg[i11]!;
          bb[di] = w00 * pbb[i00]! + w01 * pbb[i01]! + w10 * pbb[i10]! + w11 * pbb[i11]!;
        }
      }
    }

    const ir = lv.r;
    const ig = lv.g;
    const ib = lv.b;

    if (li === 0) {
      // Half-resolution narrow-band pass updates only semi-transparent pixels and their immediate ring.
      for (let y = 1; y < lh - 1; y++) {
        const row = y * lw;
        const rowU = row - lw;
        const rowD = row + lw;
        for (let x = 1; x < lw - 1; x++) {
          const i = row + x;
          const a = ia[i]!;
          if (a <= 0.002 && ia[i - 1]! <= 0.002 && ia[i + 1]! <= 0.002 && ia[rowU + x]! <= 0.002 && ia[rowD + x]! <= 0.002) continue;
          if (a >= 0.998 && ia[i - 1]! >= 0.998 && ia[i + 1]! >= 0.998 && ia[rowU + x]! >= 0.998 && ia[rowD + x]! >= 0.998) {
            fr[i] = ir[i]!; fg[i] = ig[i]!; fb[i] = ib[i]!;
            continue;
          }
          const b = 1 - a;
          const mfr = 0.25 * (fr[i - 1]! + fr[i + 1]! + fr[rowU + x]! + fr[rowD + x]!);
          const mfg = 0.25 * (fg[i - 1]! + fg[i + 1]! + fg[rowU + x]! + fg[rowD + x]!);
          const mfb = 0.25 * (fb[i - 1]! + fb[i + 1]! + fb[rowU + x]! + fb[rowD + x]!);
          const mbr = 0.25 * (br[i - 1]! + br[i + 1]! + br[rowU + x]! + br[rowD + x]!);
          const mbg = 0.25 * (bg[i - 1]! + bg[i + 1]! + bg[rowU + x]! + bg[rowD + x]!);
          const mbb = 0.25 * (bb[i - 1]! + bb[i + 1]! + bb[rowU + x]! + bb[rowD + x]!);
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
      continue;
    }

    const iters = li >= 2 ? 5 : 3;
    for (let it = 0; it < iters; it++) {
      for (let y = 0; y < lh; y++) {
        const yU = y > 0 ? y - 1 : 0;
        const yD = y + 1 < lh ? y + 1 : lh - 1;
        const row = y * lw;
        const rowU = yU * lw;
        const rowD = yD * lw;
        for (let x = 0; x < lw; x++) {
          const i = row + x;
          const xL = x > 0 ? x - 1 : 0;
          const xR = x + 1 < lw ? x + 1 : lw - 1;
          const iL = row + xL;
          const iR = row + xR;
          const iU = rowU + x;
          const iD = rowD + x;
          const a = ia[i]!;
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
