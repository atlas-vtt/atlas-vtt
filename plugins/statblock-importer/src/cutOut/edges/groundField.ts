import { expand } from './expand';
import type { GroundKind, PreparedEdgePicture, RgbPyramidLevel } from './edgeTypes';

/** Smooth coarse model of the page ground behind the figure, plus noise and classification. */
export interface GroundModel extends RgbPyramidLevel {
  readonly kind: GroundKind;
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
    return { kind: 'complex', width: gw, height: gh, r: gr, g: gg, b: gb, noise: 40, knownBgShare, isInkArt: false };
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
      const d = Math.max(dr, dg, db);

      if (k !== 255 && (k === 0 || likely[i]! <= 24)) {
        const di = d >= 255 ? 255 : d | 0;
        hist[di] = hist[di]! + 1;
        samples++;
      } else if (k !== 0 && d > 36) {
        fgNonBg++;
        if (Math.max(r, g, b) - Math.min(r, g, b) <= 22) fgLowChroma++;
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
  return { kind, width: gw, height: gh, r: gr, g: gg, b: gb, noise, knownBgShare, isInkArt };
}

export function fillGroundFieldAndDiff(gm: GroundModel, prep: PreparedEdgePicture): void {
  const { width, height, rgba, scratch, pyramid } = prep;
  const { bgHalfR: r, bgHalfG: g, bgHalfB: b, bgDiff } = scratch;
  const half = pyramid[0]!;
  expand(gm, { width: half.width, height: half.height, r, g, b });
  for (let y = 0; y < height; y++) {
    const row = (y >> 1) * half.width;
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const j = row + (x >> 1);
      const dr = Math.abs(rgba[4 * i]! - ((r[j]! + 0.5) | 0));
      const dg = Math.abs(rgba[4 * i + 1]! - ((g[j]! + 0.5) | 0));
      const db = Math.abs(rgba[4 * i + 2]! - ((b[j]! + 0.5) | 0));
      bgDiff[i] = (Math.max(dr, dg, db) * 166 + (dr + dg + db) * 30) >> 8;
    }
  }
}
