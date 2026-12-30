/** Frontier collection and half-resolution exterior distance helpers for ground matting. */

export function collectFrontier(mask: Uint8Array, w: number, h: number, queue: Int32Array): number {
  let tail = 0;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const i = row + x;
      if (!mask[i]) continue;
      if (
        (x > 0 && !mask[i - 1]) ||
        (x + 1 < w && !mask[i + 1]) ||
        (y > 0 && !mask[i - w]) ||
        (y + 1 < h && !mask[i + w])
      ) {
        queue[tail++] = i;
      }
    }
  }
  return tail;
}

export function chamferFromMask(dist: Uint8Array | Int32Array, sw: number, sh: number): void {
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
