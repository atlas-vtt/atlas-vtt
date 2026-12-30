import { expand } from './expand';
import type { RgbPyramidLevel } from './preparePicture';

interface WeightedLevel extends RgbPyramidLevel {
  readonly wt: Float32Array;
}

/** Multi-scale weighted pull-push extrapolation of sparse RGB fields. */
export function pullPushHalf(
  r0: Float32Array,
  g0: Float32Array,
  b0: Float32Array,
  w0: Float32Array,
  width: number,
  height: number,
): RgbPyramidLevel {
  const levels: WeightedLevel[] = [{ width, height, r: r0, g: g0, b: b0, wt: w0 }];

  // With no coarser level to push from, unseeded pixels must not inherit a previous brush pass.
  if (width <= 8 || height <= 8) {
    for (let i = 0; i < w0.length; i++) if (!w0[i]) r0[i] = g0[i] = b0[i] = 0;
  }
  while (levels[levels.length - 1]!.width > 8 && levels[levels.length - 1]!.height > 8) {
    const prev = levels[levels.length - 1]!;
    const { width: pw, height: ph, r: pr, g: pg, b: pb, wt: pwt } = prev;
    const nw = (pw + 1) >> 1;
    const nh = (ph + 1) >> 1;
    const nn = nw * nh;
    const nr = new Float32Array(nn);
    const ng = new Float32Array(nn);
    const nb = new Float32Array(nn);
    const nwt = new Float32Array(nn);
    for (let y = 0; y < nh; y++) {
      const y0 = y << 1;
      const y1 = y0 + 1 < ph ? y0 + 1 : y0;
      const rr0 = y0 * pw;
      const rr1 = y1 * pw;
      const dr = y * nw;
      for (let x = 0; x < nw; x++) {
        const x0 = x << 1;
        const x1 = x0 + 1 < pw ? x0 + 1 : x0;
        const i00 = rr0 + x0;
        const i01 = rr0 + x1;
        const i10 = rr1 + x0;
        const i11 = rr1 + x1;
        const w00 = pwt[i00]!;
        const w01 = pwt[i01]!;
        const w10 = pwt[i10]!;
        const w11 = pwt[i11]!;
        const ws = w00 + w01 + w10 + w11;
        if (ws > 1e-6) {
          const inv = 1 / ws;
          const di = dr + x;
          nr[di] = (pr[i00]! * w00 + pr[i01]! * w01 + pr[i10]! * w10 + pr[i11]! * w11) * inv;
          ng[di] = (pg[i00]! * w00 + pg[i01]! * w01 + pg[i10]! * w10 + pg[i11]! * w11) * inv;
          nb[di] = (pb[i00]! * w00 + pb[i01]! * w01 + pb[i10]! * w10 + pb[i11]! * w11) * inv;
          nwt[di] = ws > 2 ? 1 : ws * 0.5;
        }
      }
    }
    levels.push({ width: nw, height: nh, r: nr, g: ng, b: nb, wt: nwt });
  }

  for (let li = levels.length - 2; li >= 0; li--) {
    const cur = levels[li]!;
    expand(levels[li + 1]!, cur, cur.wt);
  }
  return levels[0]!;
}
