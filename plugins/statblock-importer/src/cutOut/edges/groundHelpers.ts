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

export function computeHalfDistToBg(
  extBg: Uint8Array,
  w: number,
  h: number,
  fsw: number,
  fsh: number,
  distHalf: Uint8Array,
  halfQ: Int32Array,
): void {
  distHalf.fill(255);
  let head = 0;
  let tail = 0;
  for (let hy = 0; hy < fsh; hy++) {
    const sy = (hy << 1) < h ? hy << 1 : h - 1;
    const row = sy * w;
    const hrow = hy * fsw;
    for (let hx = 0; hx < fsw; hx++) {
      const sx = (hx << 1) < w ? hx << 1 : w - 1;
      if (extBg[row + sx]) distHalf[hrow + hx] = 0;
    }
  }
  for (let hy = 0; hy < fsh; hy++) {
    const hrow = hy * fsw;
    for (let hx = 0; hx < fsw; hx++) {
      const i = hrow + hx;
      if (distHalf[i] !== 0) continue;
      if (
        (hx > 0 && distHalf[i - 1] !== 0) ||
        (hx + 1 < fsw && distHalf[i + 1] !== 0) ||
        (hy > 0 && distHalf[i - fsw] !== 0) ||
        (hy + 1 < fsh && distHalf[i + fsw] !== 0)
      ) {
        halfQ[tail++] = i;
      }
    }
  }
  const maxHalfDist = 16;
  while (head < tail) {
    const cur = halfQ[head++]!;
    const cd = distHalf[cur]!;
    if (cd >= maxHalfDist) continue;
    const nd = cd + 1;
    const hy = (cur / fsw) | 0;
    const hx = cur - hy * fsw;
    if (hx > 0 && distHalf[cur - 1] === 255) { distHalf[cur - 1] = nd; halfQ[tail++] = cur - 1; }
    if (hx + 1 < fsw && distHalf[cur + 1] === 255) { distHalf[cur + 1] = nd; halfQ[tail++] = cur + 1; }
    if (hy > 0 && distHalf[cur - fsw] === 255) { distHalf[cur - fsw] = nd; halfQ[tail++] = cur - fsw; }
    if (hy + 1 < fsh && distHalf[cur + fsw] === 255) { distHalf[cur + fsw] = nd; halfQ[tail++] = cur + fsw; }
  }
}
