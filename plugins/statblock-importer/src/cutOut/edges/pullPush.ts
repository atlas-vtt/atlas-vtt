/** Multi-scale weighted pull-push extrapolation of sparse half-resolution RGB fields. */

export interface ColorField {
  readonly r: Float32Array;
  readonly g: Float32Array;
  readonly b: Float32Array;
}

interface WeightedLevel {
  readonly w: number;
  readonly h: number;
  readonly r: Float32Array;
  readonly g: Float32Array;
  readonly b: Float32Array;
  readonly wt: Float32Array;
}

export function pullPushHalf(
  r0: Float32Array,
  g0: Float32Array,
  b0: Float32Array,
  w0: Float32Array,
  width: number,
  height: number,
): ColorField {
  const levels: WeightedLevel[] = [{ w: width, h: height, r: r0, g: g0, b: b0, wt: w0 }];

  while (levels[levels.length - 1]!.w > 8 && levels[levels.length - 1]!.h > 8) {
    const prev = levels[levels.length - 1]!;
    const pw = prev.w;
    const ph = prev.h;
    const nw = (pw + 1) >> 1;
    const nh = (ph + 1) >> 1;
    const nn = nw * nh;
    const nr = new Float32Array(nn);
    const ng = new Float32Array(nn);
    const nb = new Float32Array(nn);
    const nwt = new Float32Array(nn);
    const pr = prev.r;
    const pg = prev.g;
    const pb = prev.b;
    const pwt = prev.wt;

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
    levels.push({ w: nw, h: nh, r: nr, g: ng, b: nb, wt: nwt });
  }

  for (let li = levels.length - 2; li >= 0; li--) {
    const cur = levels[li]!;
    const up = levels[li + 1]!;
    const cw = cur.w;
    const ch = cur.h;
    const uw = up.w;
    const uh = up.h;
    const sx = uw / cw;
    const sy = uh / ch;
    const cr = cur.r;
    const cg = cur.g;
    const cb = cur.b;
    const cwt = cur.wt;
    const ur = up.r;
    const ug = up.g;
    const ub = up.b;

    for (let y = 0; y < ch; y++) {
      const fy = (y + 0.5) * sy - 0.5;
      const y0 = fy <= 0 ? 0 : fy >= uh - 1 ? uh - 1 : fy | 0;
      const y1 = y0 + 1 < uh ? y0 + 1 : uh - 1;
      const wy = fy <= 0 ? 0 : fy >= uh - 1 ? 0 : fy - y0;
      const wy0 = 1 - wy;
      const ur0 = y0 * uw;
      const ur1 = y1 * uw;
      const row = y * cw;
      for (let x = 0; x < cw; x++) {
        const di = row + x;
        const wc = cwt[di]!;
        if (wc >= 0.999) continue;
        const fx = (x + 0.5) * sx - 0.5;
        const x0 = fx <= 0 ? 0 : fx >= uw - 1 ? uw - 1 : fx | 0;
        const x1 = x0 + 1 < uw ? x0 + 1 : uw - 1;
        const wx = fx <= 0 ? 0 : fx >= uw - 1 ? 0 : fx - x0;
        const wx0 = 1 - wx;
        const i00 = ur0 + x0;
        const i01 = ur0 + x1;
        const i10 = ur1 + x0;
        const i11 = ur1 + x1;
        const w00 = wy0 * wx0;
        const w01 = wy0 * wx;
        const w10 = wy * wx0;
        const w11 = wy * wx;
        const pr = w00 * ur[i00]! + w01 * ur[i01]! + w10 * ur[i10]! + w11 * ur[i11]!;
        const pg = w00 * ug[i00]! + w01 * ug[i01]! + w10 * ug[i10]! + w11 * ug[i11]!;
        const pb = w00 * ub[i00]! + w01 * ub[i01]! + w10 * ub[i10]! + w11 * ub[i11]!;
        const inv = 1 - wc;
        cr[di] = wc * cr[di]! + inv * pr;
        cg[di] = wc * cg[di]! + inv * pg;
        cb[di] = wc * cb[di]! + inv * pb;
      }
    }
  }

  return { r: r0, g: g0, b: b0 };
}
