import type { RgbPyramidLevel } from './preparePicture';

// Pixel centres stay aligned even when either side of the source level is odd.
// A sparse colour field keeps its own samples wherever it has full weight.
export function expand(source: RgbPyramidLevel, target: RgbPyramidLevel, weight?: Float32Array): void {
  const { width: w, height: h, r, g, b } = source;
  const { width, height } = target;
  const sx = w / width;
  const sy = h / height;
  const left = new Int32Array(width);
  const fraction = new Float64Array(width);
  for (let x = 0; x < width; x++) {
    const u = Math.max(0, Math.min(w - 1, (x + 0.5) * sx - 0.5));
    left[x] = Math.floor(u);
    fraction[x] = u - left[x]!;
  }
  for (let y = 0; y < height; y++) {
    const v = Math.max(0, Math.min(h - 1, (y + 0.5) * sy - 0.5));
    const top = Math.floor(v);
    const wy = v - top;
    const row = top * w;
    const next = top + 1 < h ? w : 0;
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const keep = weight ? weight[i]! : 0;
      if (keep >= 0.999) continue;
      const a = row + left[x]!;
      const c = left[x]! + 1 < w ? a + 1 : a;
      const wx = fraction[x]!;
      const tl = (1 - wy) * (1 - wx);
      const tr = (1 - wy) * wx;
      const bl = wy * (1 - wx);
      const br = wy * wx;
      const red = tl * r[a]! + tr * r[c]! + bl * r[a + next]! + br * r[c + next]!;
      const green = tl * g[a]! + tr * g[c]! + bl * g[a + next]! + br * g[c + next]!;
      const blue = tl * b[a]! + tr * b[c]! + bl * b[a + next]! + br * b[c + next]!;
      target.r[i] = keep ? keep * target.r[i]! + (1 - keep) * red : red;
      target.g[i] = keep ? keep * target.g[i]! + (1 - keep) * green : green;
      target.b[i] = keep ? keep * target.b[i]! + (1 - keep) * blue : blue;
    }
  }
}
