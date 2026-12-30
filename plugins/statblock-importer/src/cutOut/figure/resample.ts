/** Pictures of numbers brought to another size, with the filter the network was trained behind. */

export interface Plane {
  readonly width: number;
  readonly height: number;
  /** Row by row, the channels of a pixel together. */
  readonly numbers: Float32Array;
}

export interface TentTable {
  readonly first: Int32Array;
  readonly offset: Int32Array;
  readonly count: Int32Array;
  readonly shares: Float64Array;
}

/** Flat typed-array tent filter weights: exact same weights as per-pixel arrays, without per-pixel object/closure overhead. */
export function tentTable(from: number, to: number): TentTable {
  const scale = from / to;
  const reach = Math.max(1, scale);
  const first = new Int32Array(to);
  const offset = new Int32Array(to);
  const count = new Int32Array(to);
  let totalShares = 0;
  for (let index = 0; index < to; index++) {
    const centre = (index + 0.5) * scale;
    const f = Math.max(0, Math.round(centre - reach));
    const end = Math.min(from, Math.round(centre + reach));
    first[index] = f;
    offset[index] = totalShares;
    count[index] = Math.max(0, end - f);
    totalShares += count[index]!;
  }
  const shares = new Float64Array(totalShares);
  for (let index = 0; index < to; index++) {
    const centre = (index + 0.5) * scale;
    const f = first[index]!;
    const off = offset[index]!;
    const n = count[index]!;
    let sum = 0;
    for (let i = 0; i < n; i++) {
      const h = Math.max(0, 1 - Math.abs(f + i + 0.5 - centre) / reach);
      shares[off + i] = h;
      sum += h;
    }
    const total = sum || 1;
    for (let i = 0; i < n; i++) shares[off + i] = shares[off + i]! / total;
  }
  return { first, offset, count, shares };
}

export function resample({ width, height, numbers }: Plane, channels: number, newWidth: number, newHeight: number): Plane {
  const across = tentTable(width, newWidth);
  const down = tentTable(height, newHeight);
  const narrowed = new Float32Array(newWidth * height * channels);
  if (channels === 1) {
    for (let y = 0; y < height; y++) {
      const srcRow = y * width;
      const dstRow = y * newWidth;
      for (let x = 0; x < newWidth; x++) {
        const f = across.first[x]!;
        const off = across.offset[x]!;
        const n = across.count[x]!;
        let sum = 0;
        for (let i = 0; i < n; i++) sum = Math.fround(sum + numbers[srcRow + f + i]! * across.shares[off + i]!);
        narrowed[dstRow + x] = sum;
      }
    }
  } else {
    for (let y = 0; y < height; y++) {
      const srcRow = y * width;
      const dstRow = y * newWidth;
      for (let x = 0; x < newWidth; x++) {
        const f = across.first[x]!;
        const off = across.offset[x]!;
        const n = across.count[x]!;
        const to = (dstRow + x) * channels;
        for (let i = 0; i < n; i++) {
          const from = (srcRow + f + i) * channels;
          const share = across.shares[off + i]!;
          for (let c = 0; c < channels; c++) narrowed[to + c] = narrowed[to + c]! + numbers[from + c]! * share;
        }
      }
    }
  }
  const result = new Float32Array(newWidth * newHeight * channels);
  const row = newWidth * channels;
  for (let y = 0; y < newHeight; y++) {
    const f = down.first[y]!;
    const off = down.offset[y]!;
    const n = down.count[y]!;
    const dstRow = y * row;
    for (let i = 0; i < n; i++) {
      const srcRow = (f + i) * row;
      const share = down.shares[off + i]!;
      for (let at = 0; at < row; at++) result[dstRow + at] = result[dstRow + at]! + narrowed[srcRow + at]! * share;
    }
  }
  return { width: newWidth, height: newHeight, numbers: result };
}
