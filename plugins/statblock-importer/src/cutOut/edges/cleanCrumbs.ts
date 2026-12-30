/** Half-resolution connected-component filtering to remove crumbs, print blocks and frame lines. */

function chamferFromMask(dist: Int32Array, sw: number, sh: number): void {
  for (let y = 0; y < sh; y++) {
    const row = y * sw;
    for (let x = 0; x < sw; x++) {
      const i = row + x;
      let d = dist[i]!;
      if (x > 0 && dist[i - 1]! + 1 < d) d = dist[i - 1]! + 1;
      if (y > 0 && dist[i - sw]! + 1 < d) d = dist[i - sw]! + 1;
      dist[i] = d;
    }
  }
  for (let y = sh - 1; y >= 0; y--) {
    const row = y * sw;
    for (let x = sw - 1; x >= 0; x--) {
      const i = row + x;
      let d = dist[i]!;
      if (x + 1 < sw && dist[i + 1]! + 1 < d) d = dist[i + 1]! + 1;
      if (y + 1 < sh && dist[i + sw]! + 1 < d) d = dist[i + sw]! + 1;
      dist[i] = d;
    }
  }
}

/**
 * Copies `likely` constrained by `known` into `outCleanP` (0..255), dropping detached specks,
 * empty-paper false blobs, detached print smudges and thin border frame lines while keeping
 * nearby sparks, drops and `known === 255` parts intact.
 */
export function cleanCrumbs(
  likely: Uint8Array,
  known: Uint8Array,
  bgDiff: Uint8Array | null,
  noise: number,
  width: number,
  height: number,
  outCleanP: Uint8Array,
): void {
  const n = width * height;
  for (let i = 0; i < n; i++) {
    const k = known[i]!;
    outCleanP[i] = k === 255 ? 255 : k === 0 ? 0 : likely[i]!;
  }

  const sw = (width + 1) >> 1;
  const sh = (height + 1) >> 1;
  const sn = sw * sh;
  const bin = new Uint8Array(sn);
  const conf = new Uint8Array(sn);
  const hasKnown = new Uint8Array(sn);
  const nonBg = new Uint8Array(sn);
  const nonBgThr = Math.min(254, Math.round(noise * 1.4 + 4));

  for (let y = 0; y < sh; y++) {
    const sy = (y << 1) < height ? y << 1 : height - 1;
    const row = sy * width;
    const drow = y * sw;
    for (let x = 0; x < sw; x++) {
      const sx = (x << 1) < width ? x << 1 : width - 1;
      const si = row + sx;
      const di = drow + x;
      const k = known[si]!;
      const p = outCleanP[si]!;
      conf[di] = p;
      if (k === 255) hasKnown[di] = 1;
      if (p >= 107 || k === 255) bin[di] = 1;
      if (bgDiff && bgDiff[si]! > nonBgThr) nonBg[di] = 1;
    }
  }

  const labels = new Int32Array(sn);
  const queue = new Int32Array(sn);
  const areas: number[] = [0];
  const confSums: number[] = [0];
  const knownFlags: number[] = [0];
  const nonBgCounts: number[] = [0];
  const minXs: number[] = [0];
  const maxXs: number[] = [0];
  const minYs: number[] = [0];
  const maxYs: number[] = [0];
  let nextLabel = 0;

  for (let i = 0; i < sn; i++) {
    if (!bin[i] || labels[i] !== 0) continue;
    nextLabel++;
    let head = 0;
    let tail = 0;
    queue[tail++] = i;
    labels[i] = nextLabel;
    let area = 0;
    let cSum = 0;
    let kFlag = 0;
    let nbCount = 0;
    let x0 = sw;
    let x1 = 0;
    let y0 = sh;
    let y1 = 0;
    while (head < tail) {
      const cur = queue[head++]!;
      const cy = (cur / sw) | 0;
      const cx = cur - cy * sw;
      area++;
      cSum += conf[cur]!;
      kFlag |= hasKnown[cur]!;
      nbCount += nonBg[cur]!;
      if (cx < x0) x0 = cx;
      if (cx > x1) x1 = cx;
      if (cy < y0) y0 = cy;
      if (cy > y1) y1 = cy;
      if (cx > 0 && bin[cur - 1] && labels[cur - 1] === 0) { labels[cur - 1] = nextLabel; queue[tail++] = cur - 1; }
      if (cx + 1 < sw && bin[cur + 1] && labels[cur + 1] === 0) { labels[cur + 1] = nextLabel; queue[tail++] = cur + 1; }
      if (cy > 0 && bin[cur - sw] && labels[cur - sw] === 0) { labels[cur - sw] = nextLabel; queue[tail++] = cur - sw; }
      if (cy + 1 < sh && bin[cur + sw] && labels[cur + sw] === 0) { labels[cur + sw] = nextLabel; queue[tail++] = cur + sw; }
    }
    areas.push(area);
    confSums.push(cSum);
    knownFlags.push(kFlag);
    nonBgCounts.push(nbCount);
    minXs.push(x0);
    maxXs.push(x1);
    minYs.push(y0);
    maxYs.push(y1);
  }

  if (nextLabel <= 1) return;

  let mainLabel = 1;
  let mainScore = -1;
  for (let l = 1; l <= nextLabel; l++) {
    const score = confSums[l]! + (knownFlags[l] ? areas[l]! * 510 : 0);
    if (score > mainScore) {
      mainScore = score;
      mainLabel = l;
    }
  }
  const mainArea = areas[mainLabel]!;

  const dist = new Int32Array(sn);
  const inf = 1_000_000;
  for (let i = 0; i < sn; i++) {
    const l = labels[i]!;
    dist[i] = l === mainLabel || (l > 0 && (knownFlags[l] || areas[l]! >= mainArea * 0.22)) ? 0 : inf;
  }
  chamferFromMask(dist, sw, sh);

  const minDists = new Int32Array(nextLabel + 1).fill(inf);
  for (let i = 0; i < sn; i++) {
    const l = labels[i]!;
    if (l > 0 && dist[i]! < minDists[l]!) minDists[l] = dist[i]!;
  }

  const side = Math.min(sw, sh);
  const keepLabel = new Uint8Array(nextLabel + 1);
  let droppedAny = false;
  for (let l = 1; l <= nextLabel; l++) {
    if (l === mainLabel || knownFlags[l] || areas[l]! >= mainArea * 0.22) {
      keepLabel[l] = 1;
      continue;
    }
    const a = areas[l]!;
    const md = minDists[l]!;
    const meanC = confSums[l]! / (a * 255);
    const bw = maxXs[l]! - minXs[l]! + 1;
    const bh = maxYs[l]! - minYs[l]! + 1;
    const touchesEdge = minXs[l]! <= 1 || minYs[l]! <= 1 || maxXs[l]! >= sw - 2 || maxYs[l]! >= sh - 2;
    const isFrameLine = touchesEdge && md > 4 && ((bw > bh * 8 && bh <= 6) || (bh > bw * 8 && bw <= 6));
    const isPaperOnly = bgDiff !== null && nonBgCounts[l]! < a * 0.08;
    const isFarSpeck = a < Math.max(24, sn * 0.0012) && md > Math.max(8, side * 0.025);
    const isDetachedSmudge = a < mainArea * 0.12 && md > Math.max(10, side * 0.03) && meanC < 0.72;
    if (isFrameLine || isPaperOnly || isFarSpeck || isDetachedSmudge) {
      droppedAny = true;
    } else {
      keepLabel[l] = 1;
    }
  }
  if (!droppedAny) return;

  const dropDil = new Uint8Array(sn);
  const rad = 5;
  for (let y = 0; y < sh; y++) {
    const row = y * sw;
    for (let x = 0; x < sw; x++) {
      const l = labels[row + x]!;
      if (l === 0 || keepLabel[l]) continue;
      const y0 = y - rad > 0 ? y - rad : 0;
      const y1 = y + rad < sh ? y + rad : sh - 1;
      const x0 = x - rad > 0 ? x - rad : 0;
      const x1 = x + rad < sw ? x + rad : sw - 1;
      for (let yy = y0; yy <= y1; yy++) {
        const rr = yy * sw;
        for (let xx = x0; xx <= x1; xx++) {
          const nl = labels[rr + xx]!;
          if (nl === 0 || !keepLabel[nl]) dropDil[rr + xx] = 1;
        }
      }
    }
  }

  for (let y = 0; y < height; y++) {
    const sy = ((y >> 1) < sh ? y >> 1 : sh - 1) * sw;
    const row = y * width;
    for (let x = 0; x < width; x++) {
      const i = row + x;
      if (known[i] !== 255 && dropDil[sy + ((x >> 1) < sw ? x >> 1 : sw - 1)]) outCleanP[i] = 0;
    }
  }
}
