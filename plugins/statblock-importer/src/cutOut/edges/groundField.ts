import type { GroundKind } from './edgeTypes';

/** Smooth coarse model of the page ground behind the figure, plus noise and classification. */
export interface GroundModel {
  readonly kind: GroundKind;
  readonly gw: number;
  readonly gh: number;
  readonly r: Float32Array;
  readonly g: Float32Array;
  readonly b: Float32Array;
  readonly noise: number;
  readonly knownBgShare: number;
  readonly isInkArt: boolean;
}

const GRID_SIDE = 32;
const MODE_GATE = 48;

function diffuseCoarseGrid(
  gr: Float32Array,
  gg: Float32Array,
  gb: Float32Array,
  fixed: Uint8Array,
  gw: number,
  gh: number,
): void {
  for (let it = 0; it < 20; it++) {
    for (let y = 0; y < gh; y++) {
      const row = y * gw;
      for (let x = 0; x < gw; x++) {
        const i = row + x;
        if (fixed[i] === 1) continue;
        let nr = 0;
        let ng = 0;
        let nb = 0;
        let nw = 0;
        if (x > 0) { const wt = fixed[i - 1] === 1 ? 2 : 1; nr += gr[i - 1]! * wt; ng += gg[i - 1]! * wt; nb += gb[i - 1]! * wt; nw += wt; }
        if (x + 1 < gw) { const wt = fixed[i + 1] === 1 ? 2 : 1; nr += gr[i + 1]! * wt; ng += gg[i + 1]! * wt; nb += gb[i + 1]! * wt; nw += wt; }
        if (y > 0) { const wt = fixed[i - gw] === 1 ? 2 : 1; nr += gr[i - gw]! * wt; ng += gg[i - gw]! * wt; nb += gb[i - gw]! * wt; nw += wt; }
        if (y + 1 < gh) { const wt = fixed[i + gw] === 1 ? 2 : 1; nr += gr[i + gw]! * wt; ng += gg[i + gw]! * wt; nb += gb[i + gw]! * wt; nw += wt; }
        if (nw > 0) {
          const blend = fixed[i] === 2 ? 0.5 : 1.0;
          const inv = blend / nw;
          gr[i] = (1 - blend) * gr[i]! + nr * inv;
          gg[i] = (1 - blend) * gg[i]! + ng * inv;
          gb[i] = (1 - blend) * gb[i]! + nb * inv;
        }
      }
    }
  }
}

/**
 * Estimates a smooth paper/ground field resistant to printed text outliers and classifies
 * whether the ground is `plain`, `textured` (parchment/paper), or `complex` (painted scene).
 */
export function estimateGround(
  rgba: Uint8ClampedArray,
  likely: Uint8Array,
  known: Uint8Array,
  width: number,
  height: number,
): GroundModel {
  const gw = GRID_SIDE;
  const gh = GRID_SIDE;
  const gn = gw * gh;
  const stride = width >= 384 && height >= 384 ? 4 : 2;
  const bins = new Uint32Array(4096);
  let modeBin = 0;
  let bgTotal = 0;
  let knownZeroCount = 0;
  let sampledTotal = 0;

  for (let y = 0; y < height; y += stride) {
    const row = y * width;
    for (let x = 0; x < width; x += stride) {
      sampledTotal++;
      const i = row + x;
      const k = known[i]!;
      if (k === 0) knownZeroCount++;
      if (k === 255 || (k !== 0 && likely[i]! > 24)) continue;
      const q = i << 2;
      const key = ((rgba[q]! >> 4) << 8) | ((rgba[q + 1]! >> 4) << 4) | (rgba[q + 2]! >> 4);
      const count = bins[key]! + 1;
      bins[key] = count;
      if (count > bins[modeBin]!) modeBin = key;
      bgTotal++;
    }
  }

  const knownBgShare = sampledTotal > 0 ? knownZeroCount / sampledTotal : 0;
  const modeR = (modeBin >> 8) * 16 + 8;
  const modeG = ((modeBin >> 4) & 15) * 16 + 8;
  const modeB = (modeBin & 15) * 16 + 8;

  const sr = new Float32Array(gn);
  const sg = new Float32Array(gn);
  const sb = new Float32Array(gn);
  const sc = new Float32Array(gn);
  const ar = new Float32Array(gn);
  const ag = new Float32Array(gn);
  const ab = new Float32Array(gn);
  const ac = new Float32Array(gn);
  const gxScale = gw / width;
  const gyScale = gh / height;

  for (let y = 0; y < height; y += stride) {
    const gy = (y * gyScale) | 0;
    const grow = (gy < gh ? gy : gh - 1) * gw;
    const row = y * width;
    for (let x = 0; x < width; x += stride) {
      const i = row + x;
      const k = known[i]!;
      if (k === 255 || (k !== 0 && likely[i]! > 24)) continue;
      const q = i << 2;
      const r = rgba[q]!;
      const g = rgba[q + 1]!;
      const b = rgba[q + 2]!;
      const gx = (x * gxScale) | 0;
      const gi = grow + (gx < gw ? gx : gw - 1);
      ar[gi] = ar[gi]! + r; ag[gi] = ag[gi]! + g; ab[gi] = ab[gi]! + b; ac[gi] = ac[gi]! + 1;
      // Ignoring pixels far from the global mode keeps dark print letters from biasing paper cells.
      if (Math.abs(r - modeR) <= MODE_GATE && Math.abs(g - modeG) <= MODE_GATE && Math.abs(b - modeB) <= MODE_GATE) {
        sr[gi] = sr[gi]! + r; sg[gi] = sg[gi]! + g; sb[gi] = sb[gi]! + b; sc[gi] = sc[gi]! + 1;
      }
    }
  }

  const gr = new Float32Array(gn);
  const gg = new Float32Array(gn);
  const gb = new Float32Array(gn);
  const fixed = new Uint8Array(gn);
  const minCell = stride === 4 ? 2 : 4;
  for (let i = 0; i < gn; i++) {
    if (sc[i]! >= minCell) {
      const inv = 1 / sc[i]!;
      gr[i] = sr[i]! * inv; gg[i] = sg[i]! * inv; gb[i] = sb[i]! * inv;
      fixed[i] = 1;
    } else if (ac[i]! >= minCell) {
      const inv = 1 / ac[i]!;
      gr[i] = ar[i]! * inv; gg[i] = ag[i]! * inv; gb[i] = ab[i]! * inv;
      fixed[i] = 2;
    } else {
      gr[i] = modeR; gg[i] = modeG; gb[i] = modeB;
    }
  }
  diffuseCoarseGrid(gr, gg, gb, fixed, gw, gh);

  if (bgTotal < 24) {
    return { kind: 'complex', gw, gh, r: gr, g: gg, b: gb, noise: 40, knownBgShare, isInkArt: false };
  }

  const hist = new Uint32Array(256);
  let samples = 0;
  let fgNonBg = 0;
  let fgLowChroma = 0;
  for (let y = 0; y < height; y += stride) {
    const gy = (y * gyScale) | 0;
    const grow = (gy < gh ? gy : gh - 1) * gw;
    const row = y * width;
    for (let x = 0; x < width; x += stride) {
      const i = row + x;
      const k = known[i]!;
      const q = i << 2;
      const r = rgba[q]!;
      const g = rgba[q + 1]!;
      const b = rgba[q + 2]!;
      const gx = (x * gxScale) | 0;
      const gi = grow + (gx < gw ? gx : gw - 1);
      const dr = Math.abs(r - gr[gi]!);
      const dg = Math.abs(g - gg[gi]!);
      const db = Math.abs(b - gb[gi]!);
      const d = dr > dg ? (dr > db ? dr : db) : (dg > db ? dg : db);

      if (k !== 255 && (k === 0 || likely[i]! <= 24)) {
        const di = d >= 255 ? 255 : d | 0;
        hist[di] = hist[di]! + 1;
        samples++;
      } else if (k !== 0 && d > 36) {
        fgNonBg++;
        const hi = r > g ? (r > b ? r : b) : (g > b ? g : b);
        const lo = r < g ? (r < b ? r : b) : (g < b ? g : b);
        if (hi - lo <= 22) fgLowChroma++;
      }
    }
  }

  let acc = 0;
  let q50 = 255;
  let q75 = 255;
  const t50 = samples * 0.5;
  const t75 = samples * 0.75;
  for (let v = 0; v < 256; v++) {
    acc += hist[v]!;
    if (q50 === 255 && acc >= t50) q50 = v;
    if (q75 === 255 && acc >= t75) { q75 = v; break; }
  }

  let kind: GroundKind = 'complex';
  let noise = 30;
  if (q50 <= 3 && q75 <= 8) {
    kind = 'plain';
    noise = Math.max(3, q75 * 1.4);
  } else if (q50 <= 18 && q75 <= 32) {
    kind = 'textured';
    noise = Math.max(7, q75 * 1.35);
  }
  const isInkArt = kind !== 'complex' && fgNonBg >= 16 && fgLowChroma >= fgNonBg * 0.88;
  return { kind, gw, gh, r: gr, g: gg, b: gb, noise, knownBgShare, isInkArt };
}

/**
 * Upsamples the coarse ground field to half-resolution and fills the full-resolution `bgDiff`
 * byte buffer by processing 2x2 full-res blocks per half-res ground sample.
 */
export function fillGroundFieldAndDiff(
  gm: GroundModel,
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  halfWidth: number,
  halfHeight: number,
  bgHalfR: Float32Array,
  bgHalfG: Float32Array,
  bgHalfB: Float32Array,
  bgDiff: Uint8Array,
): void {
  const { gw, gh, r: gr, g: gg, b: gb } = gm;
  const sx = gw / halfWidth;
  const sy = gh / halfHeight;

  for (let hy = 0; hy < halfHeight; hy++) {
    const fy = (hy + 0.5) * sy - 0.5;
    const y0 = fy <= 0 ? 0 : fy >= gh - 1 ? gh - 1 : fy | 0;
    const y1 = y0 + 1 < gh ? y0 + 1 : gh - 1;
    const wy = fy <= 0 ? 0 : fy >= gh - 1 ? 0 : fy - y0;
    const wy0 = 1 - wy;
    const r0 = y0 * gw;
    const r1 = y1 * gw;
    const hrow = hy * halfWidth;
    const sy0 = hy << 1;
    const sy1 = sy0 + 1;
    const hasY1 = sy1 < height;
    const frow0 = sy0 * width;
    const frow1 = sy1 * width;

    for (let hx = 0; hx < halfWidth; hx++) {
      const fx = (hx + 0.5) * sx - 0.5;
      const x0 = fx <= 0 ? 0 : fx >= gw - 1 ? gw - 1 : fx | 0;
      const x1 = x0 + 1 < gw ? x0 + 1 : gw - 1;
      const wx = fx <= 0 ? 0 : fx >= gw - 1 ? 0 : fx - x0;
      const wx0 = 1 - wx;
      const i00 = r0 + x0;
      const i01 = r0 + x1;
      const i10 = r1 + x0;
      const i11 = r1 + x1;
      const w00 = wy0 * wx0;
      const w01 = wy0 * wx;
      const w10 = wy * wx0;
      const w11 = wy * wx;
      const br = w00 * gr[i00]! + w01 * gr[i01]! + w10 * gr[i10]! + w11 * gr[i11]!;
      const bg = w00 * gg[i00]! + w01 * gg[i01]! + w10 * gg[i10]! + w11 * gg[i11]!;
      const bb = w00 * gb[i00]! + w01 * gb[i01]! + w10 * gb[i10]! + w11 * gb[i11]!;
      const hi = hrow + hx;
      bgHalfR[hi] = br; bgHalfG[hi] = bg; bgHalfB[hi] = bb;

      const br8 = (br + 0.5) | 0;
      const bg8 = (bg + 0.5) | 0;
      const bb8 = (bb + 0.5) | 0;
      const sx0 = hx << 1;
      const sx1 = sx0 + 1;
      const hasX1 = sx1 < width;

      const writeDiff = (di: number): void => {
        const q = di << 2;
        const dr = rgba[q]! >= br8 ? rgba[q]! - br8 : br8 - rgba[q]!;
        const dg = rgba[q + 1]! >= bg8 ? rgba[q + 1]! - bg8 : bg8 - rgba[q + 1]!;
        const db = rgba[q + 2]! >= bb8 ? rgba[q + 2]! - bb8 : bb8 - rgba[q + 2]!;
        const linf = dr > dg ? (dr > db ? dr : db) : (dg > db ? dg : db);
        const d = (linf * 166 + (dr + dg + db) * 30) >> 8;
        bgDiff[di] = d > 255 ? 255 : d;
      };
      writeDiff(frow0 + sx0);
      if (hasX1) writeDiff(frow0 + sx1);
      if (hasY1) {
        writeDiff(frow1 + sx0);
        if (hasX1) writeDiff(frow1 + sx1);
      }
    }
  }
}
