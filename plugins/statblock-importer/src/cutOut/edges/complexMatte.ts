import type { PreparedEdgePicture, SolveStats } from './edgeTypes';
import { pullPushHalf } from './pullPush';

// Precomputed exp(-d2 / (2 * 20^2)) for d2 = 0..8192 in steps of 16.
const EXP_LUT_SIZE = 512;
const EXP_LUT = new Float32Array(EXP_LUT_SIZE);
for (let k = 0; k < EXP_LUT_SIZE; k++) {
  EXP_LUT[k] = Math.exp(-(k * 16) / (2 * 20 * 20));
}

function fastAffinity(dr: number, dg: number, db: number): number {
  const bin = (dr * dr + dg * dg + db * db) >> 4;
  return bin < EXP_LUT_SIZE ? EXP_LUT[bin]! : 0;
}

/**
 * Solves soft alpha on complex painted scenes where no uniform page ground exists.
 * Builds a locally adaptive trimap band, extrapolates half-resolution local FG/BG color models,
 * evaluates multi-sample color-line projections, and runs a compact precomputed-weight narrow-band polish.
 */
export function solveComplexMatte(
  prep: PreparedEdgePicture,
  known: Uint8Array,
): SolveStats {
  const { width: w, height: h, rgba, pyramid, scratch } = prep;
  const { cleanP, alpha, bfsQ: unknownIdx } = scratch;
  const l0 = pyramid[0]!;
  const sw = l0.width;
  const sh = l0.height;
  const sn = sw * sh;

  const pHalf = new Uint8Array(sn);
  const kHalf = new Uint8Array(sn);
  for (let y = 0; y < sh; y++) {
    const sy = (y << 1) < h ? y << 1 : h - 1;
    const row = sy * w;
    const drow = y * sw;
    for (let x = 0; x < sw; x++) {
      const sx = (x << 1) < w ? x << 1 : w - 1;
      const si = row + sx;
      pHalf[drow + x] = cleanP[si]!;
      kHalf[drow + x] = known[si]!;
    }
  }

  const unkHalf = new Uint8Array(sn);
  let contourCount = 0;
  for (let y = 1; y < sh - 1; y++) {
    const row = y * sw;
    for (let x = 1; x < sw - 1; x++) {
      const i = row + x;
      const kh = kHalf[i]!;
      if (kh === 0 || kh === 255) continue;
      const p = pHalf[i]!;
      if (p > 20 && p < 235) { unkHalf[i] = 1; continue; }
      const isFg = p >= 128;
      if (
        (pHalf[i - 1]! >= 128) !== isFg ||
        (pHalf[i + 1]! >= 128) !== isFg ||
        (pHalf[i - sw]! >= 128) !== isFg ||
        (pHalf[i + sw]! >= 128) !== isFg
      ) {
        contourCount++;
        const gx = Math.abs(l0.r[i + 1]! - l0.r[i - 1]!) + Math.abs(l0.g[i + 1]! - l0.g[i - 1]!) + Math.abs(l0.b[i + 1]! - l0.b[i - 1]!);
        const gy = Math.abs(l0.r[i + sw]! - l0.r[i - sw]!) + Math.abs(l0.g[i + sw]! - l0.g[i - sw]!) + Math.abs(l0.b[i + sw]! - l0.b[i - sw]!);
        const rad = gx + gy > 140 ? 2 : 3;
        const y0 = y - rad > 0 ? y - rad : 0;
        const y1 = y + rad < sh ? y + rad : sh - 1;
        const x0 = x - rad > 0 ? x - rad : 0;
        const x1 = x + rad < sw ? x + rad : sw - 1;
        for (let yy = y0; yy <= y1; yy++) {
          const rr = yy * sw;
          for (let xx = x0; xx <= x1; xx++) {
            if (kHalf[rr + xx] === 128) unkHalf[rr + xx] = 1;
          }
        }
      }
    }
  }

  const fr0 = new Float32Array(sn);
  const fg0 = new Float32Array(sn);
  const fb0 = new Float32Array(sn);
  const fw0 = new Float32Array(sn);
  const br0 = new Float32Array(sn);
  const bg0 = new Float32Array(sn);
  const bb0 = new Float32Array(sn);
  const bw0 = new Float32Array(sn);
  for (let i = 0; i < sn; i++) {
    if (unkHalf[i]) continue;
    const kh = kHalf[i]!;
    if (kh === 255 || (kh !== 0 && pHalf[i]! >= 128)) {
      fr0[i] = l0.r[i]!; fg0[i] = l0.g[i]!; fb0[i] = l0.b[i]!; fw0[i] = 1;
    } else {
      br0[i] = l0.r[i]!; bg0[i] = l0.g[i]!; bb0[i] = l0.b[i]!; bw0[i] = 1;
    }
  }

  const fField = pullPushHalf(fr0, fg0, fb0, fw0, sw, sh);
  const bField = pullPushHalf(br0, bg0, bb0, bw0, sw, sh);

  alpha.fill(0);
  let uCount = 0;
  let confSum = 0;
  const probeStep = 4;
  const inv255 = 1 / 255;

  for (let y = 0; y < h; y++) {
    const row = y * w;
    const hy = (y >> 1) < sh ? y >> 1 : sh - 1;
    const hrow = hy * sw;
    const hyU = hy >= probeStep ? hy - probeStep : 0;
    const hyD = hy + probeStep < sh ? hy + probeStep : sh - 1;
    for (let x = 0; x < w; x++) {
      const i = row + x;
      const k = known[i]!;
      if (k === 255) { alpha[i] = 1; continue; }
      if (k === 0) continue;
      const hx = (x >> 1) < sw ? x >> 1 : sw - 1;
      const hi = hrow + hx;
      const p8 = cleanP[i]!;
      if (!unkHalf[hi] && (p8 >= 240 || p8 <= 15)) {
        alpha[i] = p8 >= 128 ? 1 : 0;
        continue;
      }

      const p = p8 * inv255;
      const q = i << 2;
      const ir = rgba[q]!;
      const ig = rgba[q + 1]!;
      const ib = rgba[q + 2]!;
      const hxL = hx >= probeStep ? hx - probeStep : 0;
      const hxR = hx + probeStep < sw ? hx + probeStep : sw - 1;
      const idx0 = hi;
      const idx1 = hrow + hxL;
      const idx2 = hrow + hxR;
      const idx3 = hyU * sw + hx;
      const idx4 = hyD * sw + hx;

      let bestCost = 1e18;
      let bestA = p;
      let bestConf = 0;
      for (let s = 0; s < 5; s++) {
        const si = s === 0 ? idx0 : s === 1 ? idx1 : s === 2 ? idx2 : s === 3 ? idx3 : idx4;
        const fR = fField.r[si]!;
        const fG = fField.g[si]!;
        const fB = fField.b[si]!;
        const bR = bField.r[si]!;
        const bG = bField.g[si]!;
        const bB = bField.b[si]!;
        const dR = fR - bR;
        const dG = fG - bG;
        const dB = fB - bB;
        const denom = dR * dR + dG * dG + dB * dB;
        if (denom < 320) continue;
        let aEst = ((ir - bR) * dR + (ig - bG) * dG + (ib - bB) * dB) / denom;
        if (aEst < 0) aEst = 0; else if (aEst > 1) aEst = 1;
        const er = ir - (aEst * fR + (1 - aEst) * bR);
        const eg = ig - (aEst * fG + (1 - aEst) * bG);
        const eb = ib - (aEst * fB + (1 - aEst) * bB);
        const err2 = er * er + eg * eg + eb * eb;
        const dp = aEst - p;
        const cost = err2 + (s === 0 ? 0 : 120) + 1200 * dp * dp;
        if (cost < bestCost) {
          bestCost = cost;
          bestA = aEst;
          const sepConf = denom >= 3200 ? 1 : denom / 3200;
          const fitConf = Math.exp(-err2 / (0.28 * denom + 700));
          bestConf = sepConf * fitConf;
        }
      }

      alpha[i] = bestConf * bestA + (1 - bestConf) * p;
      unknownIdx[uCount++] = i;
      confSum += bestConf;
    }
  }

  // Precompute bilateral weights ONCE for unknown pixels only, then run 6 ultra-fast Gauss-Seidel sweeps.
  const dataL = 0.25;
  const wL = new Float32Array(uCount);
  const wR = new Float32Array(uCount);
  const wU = new Float32Array(uCount);
  const wD = new Float32Array(uCount);
  const rhs = new Float32Array(uCount);
  const invSum = new Float32Array(uCount);

  for (let idx = 0; idx < uCount; idx++) {
    const i = unknownIdx[idx]!;
    const y = (i / w) | 0;
    const x = i - y * w;
    const q = i << 2;
    const r = rgba[q]!;
    const g = rgba[q + 1]!;
    const b = rgba[q + 2]!;
    let sum = dataL;
    if (x > 0) { const nq = (i - 1) << 2; const wt = fastAffinity(r - rgba[nq]!, g - rgba[nq + 1]!, b - rgba[nq + 2]!); wL[idx] = wt; sum += wt; }
    if (x + 1 < w) { const nq = (i + 1) << 2; const wt = fastAffinity(r - rgba[nq]!, g - rgba[nq + 1]!, b - rgba[nq + 2]!); wR[idx] = wt; sum += wt; }
    if (y > 0) { const nq = (i - w) << 2; const wt = fastAffinity(r - rgba[nq]!, g - rgba[nq + 1]!, b - rgba[nq + 2]!); wU[idx] = wt; sum += wt; }
    if (y + 1 < h) { const nq = (i + w) << 2; const wt = fastAffinity(r - rgba[nq]!, g - rgba[nq + 1]!, b - rgba[nq + 2]!); wD[idx] = wt; sum += wt; }
    rhs[idx] = dataL * alpha[i]!;
    invSum[idx] = 1 / sum;
  }

  for (let iter = 0; iter < 6; iter++) {
    const rev = (iter & 1) === 1;
    const start = rev ? uCount - 1 : 0;
    const end = rev ? -1 : uCount;
    const step = rev ? -1 : 1;
    for (let idx = start; idx !== end; idx += step) {
      const i = unknownIdx[idx]!;
      const num =
        rhs[idx]! +
        (wL[idx]! > 0 ? wL[idx]! * alpha[i - 1]! : 0) +
        (wR[idx]! > 0 ? wR[idx]! * alpha[i + 1]! : 0) +
        (wU[idx]! > 0 ? wU[idx]! * alpha[i - w]! : 0) +
        (wD[idx]! > 0 ? wD[idx]! * alpha[i + w]! : 0);
      alpha[i] = num * invSum[idx]!;
    }
  }

  const edgeConfidence = uCount > 0 ? confSum / uCount : 0.7;
  const bandWidth = contourCount > 0 ? Math.max(2, Math.min(32, uCount / (contourCount * 2))) : 6;
  return { edgeConfidence, bandWidth };
}
