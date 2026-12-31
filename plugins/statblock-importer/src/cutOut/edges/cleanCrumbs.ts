interface Island {
  area: number;
  confidence: number;
  pinned: boolean;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/**
 * Copies `likely` constrained by `known` into `outCleanP` (0..255), dropping detached specks,
 * detached print smudges and thin border frame lines while keeping
 * nearby sparks, drops and `known === 255` parts intact.
 */
export function cleanCrumbs(
  likely: Uint8Array,
  known: Uint8Array,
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
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      if (outCleanP[2 * (y * width + x)]! >= 107) bin[y * sw + x] = 1;
    }
  }

  const labels = new Int32Array(sn);
  const queue = new Int32Array(sn);
  const islands: Island[] = [];
  let mainArea = 0;
  let mainScore = -1;
  for (let i = 0; i < sn; i++) {
    if (!bin[i] || labels[i]) continue;
    const nextLabel = islands.length + 1;
    let head = 0;
    let tail = 0;
    queue[tail++] = i;
    labels[i] = nextLabel;
    let cSum = 0;
    let pinned = false;
    let x0 = sw;
    let x1 = 0;
    let y0 = sh;
    let y1 = 0;
    while (head < tail) {
      const cur = queue[head++]!;
      const cy = (cur / sw) | 0;
      const cx = cur - cy * sw;
      const source = 2 * (cy * width + cx);
      cSum += outCleanP[source]!;
      if (known[source] === 255) pinned = true;
      if (cx < x0) x0 = cx;
      if (cx > x1) x1 = cx;
      if (cy < y0) y0 = cy;
      if (cy > y1) y1 = cy;
      if (cx > 0 && bin[cur - 1] && labels[cur - 1] === 0) { labels[cur - 1] = nextLabel; queue[tail++] = cur - 1; }
      if (cx + 1 < sw && bin[cur + 1] && labels[cur + 1] === 0) { labels[cur + 1] = nextLabel; queue[tail++] = cur + 1; }
      if (cy > 0 && bin[cur - sw] && labels[cur - sw] === 0) { labels[cur - sw] = nextLabel; queue[tail++] = cur - sw; }
      if (cy + 1 < sh && bin[cur + sw] && labels[cur + sw] === 0) { labels[cur + sw] = nextLabel; queue[tail++] = cur + sw; }
    }
    islands.push({ area: tail, confidence: cSum / (tail * 255), pinned, x0, x1, y0, y1 });
    const score = cSum + (pinned ? tail * 510 : 0);
    if (score > mainScore) {
      mainScore = score;
      mainArea = tail;
    }
  }
  if (islands.length <= 1) return;
  const keepLabel = new Uint8Array(islands.length + 1);
  islands.forEach(({ pinned, area }, i) => {
    if (pinned || area >= mainArea * 0.22) keepLabel[i + 1] = 1;
  });
  const inf = sw + sh;
  const dist = queue;
  for (let i = 0; i < sn; i++) dist[i] = keepLabel[labels[i]!] ? 0 : inf;
  chamferFromMask(dist, sw, sh);

  const minDists = new Int32Array(islands.length + 1).fill(inf);
  for (let i = 0; i < sn; i++) {
    const l = labels[i]!;
    if (l > 0 && dist[i]! < minDists[l]!) minDists[l] = dist[i]!;
  }

  const side = Math.min(sw, sh);
  let droppedAny = false;
  for (let l = 1; l <= islands.length; l++) {
    if (keepLabel[l]) continue;
    const { x0, y0, x1, y1, confidence, area: a } = islands[l - 1]!;
    const md = minDists[l]!;
    const bw = x1 - x0 + 1;
    const bh = y1 - y0 + 1;
    const touchesEdge = x0 <= 1 || y0 <= 1 || x1 >= sw - 2 || y1 >= sh - 2;
    const isFrameLine = touchesEdge && md > 4 && ((bw > bh * 8 && bh <= 6) || (bh > bw * 8 && bw <= 6));
    const isFarSpeck = a < Math.max(24, sn * 0.0012) && md > Math.max(8, side * 0.025);
    const isDetachedSmudge = a < mainArea * 0.12 && md > Math.max(10, side * 0.03) && confidence < 0.72;
    if (isFrameLine || isFarSpeck || isDetachedSmudge) {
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
      const x0 = Math.max(0, x - rad);
      const x1 = Math.min(sw, x + rad + 1);
      const bottom = Math.min(sh, y + rad + 1);
      for (let yy = Math.max(0, y - rad); yy < bottom; yy++) {
        dropDil.fill(1, yy * sw + x0, yy * sw + x1);
      }
    }
  }

  for (let y = 0; y < height; y++) {
    const sy = (y >> 1) * sw;
    for (let x = 0; x < width; x++) {
      const di = sy + (x >> 1);
      if (dropDil[di] && !keepLabel[labels[di]!] && known[y * width + x] !== 255) outCleanP[y * width + x] = 0;
    }
  }
}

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
