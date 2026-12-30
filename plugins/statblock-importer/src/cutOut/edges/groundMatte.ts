import type { PreparedEdgePicture, SolveStats } from './edgeTypes';
import type { GroundModel } from './groundField';
import { collectFrontier, computeHalfDistToBg } from './groundHelpers';
import { pullPushHalf } from './pullPush';

/**
 * Solves soft alpha on plain or gently textured grounds (white paper, parchment, paper with print).
 * Uses frontier-only exterior flood-fill to protect enclosed white interiors (beards, bones, ink art),
 * connected non-ground BFS to recover thin parts dropped by coarse `likely`, and exact ground matting.
 */
export function solveGroundMatte(
  prep: PreparedEdgePicture,
  gm: GroundModel,
  known: Uint8Array,
): SolveStats {
  const { width: w, height: h, rgba, scratch } = prep;
  const n = w * h;
  const { cleanP, bgDiff, alpha, extBg, reachable, depth, bfsQ, bgHalfR, bgHalfG, bgHalfB, distHalf, halfQ } = scratch;
  const fsw = prep.pyramid[0]!.width;
  const fsh = prep.pyramid[0]!.height;

  const isPlain = gm.kind === 'plain';
  const tauBg = isPlain ? Math.max(5, Math.round(gm.noise * 1.1)) : Math.min(26, Math.max(9, Math.round(gm.noise * 1.1)));
  const tauConnect = isPlain ? Math.max(7, Math.round(gm.noise * 1.5)) : Math.min(34, Math.max(13, Math.round(gm.noise * 1.35)));
  const tauSolid = isPlain ? 28 : Math.min(60, Math.max(30, Math.round(gm.noise * 2.4)));

  // Step 1: Exterior background flood-fill. On B&W ink art where PageArt already cleared the exterior,
  // avoid seeding inside enclosed interiors whose white fill coarse neural masks often score low.
  extBg.fill(0);
  depth.fill(0);
  const keepEnclosedInk = gm.isInkArt && gm.knownBgShare >= 0.12;
  for (let i = 0; i < n; i++) {
    const k = known[i]!;
    if (k === 0) extBg[i] = 1;
    else if (!keepEnclosedInk && k !== 255 && cleanP[i]! <= 36 && bgDiff[i]! <= tauBg) extBg[i] = 1;
  }

  let head = 0;
  let tail = collectFrontier(extBg, w, h, bfsQ);
  const maxErodeHighP = isPlain ? 26 : 20;
  const tryEnqueueExt = (nb: number, curDepth: number): void => {
    if (extBg[nb] || known[nb] === 255 || bgDiff[nb]! > tauBg) return;
    const np = cleanP[nb]!;
    let nextDepth = 0;
    if (np > 204) {
      nextDepth = curDepth + 1;
      if (nextDepth > maxErodeHighP) return;
    }
    if (np > 140 || gm.isInkArt) {
      const ny = (nb / w) | 0;
      const nx = nb - ny * w;
      if (nx > 0 && nx + 1 < w && bgDiff[nb - 1]! > tauConnect && bgDiff[nb + 1]! > tauConnect) return;
      if (ny > 0 && ny + 1 < h && bgDiff[nb - w]! > tauConnect && bgDiff[nb + w]! > tauConnect) return;
      if (nx > 0 && nx + 1 < w && ny > 0 && ny + 1 < h) {
        if (bgDiff[nb - w - 1]! > tauConnect && bgDiff[nb + w + 1]! > tauConnect) return;
        if (bgDiff[nb - w + 1]! > tauConnect && bgDiff[nb + w - 1]! > tauConnect) return;
      }
    }
    extBg[nb] = 1;
    depth[nb] = nextDepth;
    bfsQ[tail++] = nb;
  };

  while (head < tail) {
    const cur = bfsQ[head++]!;
    const cy = (cur / w) | 0;
    const cx = cur - cy * w;
    const cd = depth[cur]!;
    if (cx > 0) tryEnqueueExt(cur - 1, cd);
    if (cx + 1 < w) tryEnqueueExt(cur + 1, cd);
    if (cy > 0) tryEnqueueExt(cur - w, cd);
    if (cy + 1 < h) tryEnqueueExt(cur + w, cd);
  }

  // Step 2: Connected thin-part recovery BFS (spears, claws, whiskers, staffs, mist).
  reachable.fill(0);
  depth.fill(0);
  for (let i = 0; i < n; i++) {
    const k = known[i]!;
    if (k === 255 || (k !== 0 && !extBg[i] && (cleanP[i]! >= 115 || keepEnclosedInk))) reachable[i] = 1;
  }
  head = 0;
  tail = collectFrontier(reachable, w, h, bfsQ);
  const maxReach = isPlain ? 96 : 56;
  while (head < tail) {
    const cur = bfsQ[head++]!;
    const rd = depth[cur]!;
    if (rd >= maxReach) continue;
    const cy = (cur / w) | 0;
    const cx = cur - cy * w;
    const y0 = cy > 0 ? cy - 1 : 0;
    const y1 = cy + 1 < h ? cy + 1 : h - 1;
    const x0 = cx > 0 ? cx - 1 : 0;
    const x1 = cx + 1 < w ? cx + 1 : w - 1;
    for (let ny = y0; ny <= y1; ny++) {
      const nrow = ny * w;
      for (let nx = x0; nx <= x1; nx++) {
        const nb = nrow + nx;
        if (reachable[nb] || extBg[nb] || known[nb] === 0 || bgDiff[nb]! <= tauConnect) continue;
        reachable[nb] = 1;
        depth[nb] = cleanP[nb]! >= 76 ? 0 : rd + 1;
        bfsQ[tail++] = nb;
      }
    }
  }

  // Step 3: Half-resolution distance from exterior background (capped at 16 half-px = 32 full-px).
  computeHalfDistToBg(extBg, w, h, fsw, fsh, distHalf, halfQ);

  // Step 4: Local sure-FG color field seeded strictly from opaque non-background pixels:
  // either deep high-confidence interior, or strong non-background cores (e.g. recovered spears)
  // that are not touching extBg, keeping soft feathers and white bellies out of F.
  const fsn = fsw * fsh;
  const fr0 = new Float32Array(fsn);
  const fg0 = new Float32Array(fsn);
  const fb0 = new Float32Array(fsn);
  const fw0 = new Float32Array(fsn);
  const tauStrong = isPlain ? 85 : Math.min(115, Math.max(80, Math.round(gm.noise * 4)));
  const seedFg = (strict: boolean, minDiff: number): number => {
    let count = 0;
    const w2 = w << 1;
    for (let y = 0; y < fsh; y++) {
      const sy = (y << 1) < h - 1 ? y << 1 : h - 2;
      const row = sy * w;
      const drow = y * fsw;
      for (let x = 0; x < fsw; x++) {
        const sx = (x << 1) < w - 1 ? x << 1 : w - 2;
        const si = row + sx;
        const di = drow + x;
        if (fw0[di]! > 0 || !reachable[si]) continue;
        const d = bgDiff[si]!;
        if (d < minDiff) continue;
        if (strict) {
          // A pixel on a soft feather ramp has a much stronger neighbour 2px inward; skip slopes so F stays unmixed.
          const onPlateau =
            (sx < 2 || bgDiff[si - 2]! <= d + 16) &&
            (sx + 2 >= w || bgDiff[si + 2]! <= d + 16) &&
            (sy < 2 || bgDiff[si - w2]! <= d + 16) &&
            (sy + 2 >= h || bgDiff[si + w2]! <= d + 16);
          if (!onPlateau) continue;
          const isDeepSure = known[si] === 255 || (cleanP[si]! >= 210 && distHalf[di]! >= 2);
          const isStrongCore = d >= tauStrong && sx > 0 && sy > 0 && !extBg[si - 1] && !extBg[si + 1] && !extBg[si - w] && !extBg[si + w];
          if (!isDeepSure && !isStrongCore) continue;
        }
        const q = si << 2;
        fr0[di] = rgba[q]!; fg0[di] = rgba[q + 1]!; fb0[di] = rgba[q + 2]!; fw0[di] = 1;
        count++;
      }
    }
    return count;
  };
  if (seedFg(true, tauSolid) < 8) seedFg(false, Math.min(200, tauSolid * 2));
  const fgHalf = pullPushHalf(fr0, fg0, fb0, fw0, fsw, fsh);

  // Step 5: Exact ground alpha solve.
  alpha.fill(0);
  const tauDead = isPlain ? 2.5 : Math.min(18, gm.noise * 0.72);
  let confSum = 0;
  let softCount = 0;
  let borderEdgeCount = 0;

  for (let y = 0; y < h; y++) {
    const row = y * w;
    const frow = ((y >> 1) < fsh ? y >> 1 : fsh - 1) * fsw;
    for (let x = 0; x < w; x++) {
      const i = row + x;
      const k = known[i]!;
      if (k === 255) { alpha[i] = 1; continue; }
      if (k === 0 || extBg[i] || !reachable[i]) continue;

      const fi = frow + ((x >> 1) < fsw ? x >> 1 : fsw - 1);
      const db = distHalf[fi]! << 1;
      const p8 = cleanP[i]!;
      if (bgDiff[i]! <= tauBg && (p8 >= 90 || keepEnclosedInk)) { alpha[i] = 1; continue; }
      if (db >= 32 && (p8 >= 115 || keepEnclosedInk)) { alpha[i] = 1; continue; }
      if (db >= 18 && p8 >= 235 && bgDiff[i]! >= tauSolid) { alpha[i] = 1; continue; }
      if (db <= 2) borderEdgeCount++;

      const bR = bgHalfR[fi]!;
      const bG = bgHalfG[fi]!;
      const bB = bgHalfB[fi]!;
      const q = i << 2;
      const ir = rgba[q]!;
      const ig = rgba[q + 1]!;
      const ib = rgba[q + 2]!;

      const eR = ir < bR ? Math.max(0, bR - ir - tauDead) / Math.max(1, bR - tauDead) : Math.max(0, ir - bR - tauDead) / Math.max(1, 255 - bR - tauDead);
      const eG = ig < bG ? Math.max(0, bG - ig - tauDead) / Math.max(1, bG - tauDead) : Math.max(0, ig - bG - tauDead) / Math.max(1, 255 - bG - tauDead);
      const eB = ib < bB ? Math.max(0, bB - ib - tauDead) / Math.max(1, bB - tauDead) : Math.max(0, ib - bB - tauDead) / Math.max(1, 255 - bB - tauDead);
      let aMin = eR > eG ? (eR > eB ? eR : eB) : (eG > eB ? eG : eB);
      if (aMin > 1) aMin = 1;

      const fR = fgHalf.r[fi]!;
      const fG = fgHalf.g[fi]!;
      const fB = fgHalf.b[fi]!;
      const dR = fR - bR;
      const dG = fG - bG;
      const dB = fB - bB;
      const denom = dR * dR + dG * dG + dB * dB;
      let aEst = aMin;
      let localConf = isPlain ? 0.92 : 0.78;

      if (denom > 400) {
        let aProj = ((ir - bR) * dR + (ig - bG) * dG + (ib - bB) * dB) / denom;
        if (aProj < 0) aProj = 0; else if (aProj > 1) aProj = 1;
        const resR = ir - (aProj * fR + (1 - aProj) * bR);
        const resG = ig - (aProj * fG + (1 - aProj) * bG);
        const resB = ib - (aProj * fB + (1 - aProj) * bB);
        const res2 = resR * resR + resG * resG + resB * resB;
        const fit = Math.exp(-res2 / (0.32 * denom + 550));
        const aBlend = fit * aProj + (1 - fit) * aMin;
        aEst = aBlend > aMin ? aBlend : aMin;
        localConf = Math.min(1, denom / 3600) * (0.4 + 0.6 * fit);
      }

      if (db >= 8 && p8 >= 195 && aEst > 0.35) {
        const t = Math.min(1, (db - 7) / 10);
        aEst += t * (1 - aEst);
      } else if (db >= 5 && denom < 900 && p8 >= 180) {
        const t = Math.min(1, (db - 4) / 8);
        aEst += t * (1 - aEst);
      }

      if (aEst > 0.96) aEst = 1;
      alpha[i] = aEst;
      if (aEst > 0.03 && aEst < 0.97) {
        confSum += localConf;
        softCount++;
      }
    }
  }

  const edgeConfidence = softCount > 0 ? confSum / softCount : isPlain ? 0.95 : 0.8;
  const bandWidth = borderEdgeCount > 0 ? Math.max(1, Math.min(32, (softCount / borderEdgeCount) * 3)) : 2;
  return { edgeConfidence, bandWidth };
}
