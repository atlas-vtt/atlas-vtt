/** Pictures of numbers brought to another size, with the filter the network was trained behind. */

export interface Plane {
  readonly width: number;
  readonly height: number;
  /** Row by row, the channels of a pixel together. */
  readonly numbers: Float32Array;
}

/** For each new pixel the old ones it is made of: a tent as wide as a new pixel, or as an old one where those are larger. */
function tents(from: number, to: number): readonly { readonly first: number; readonly shares: readonly number[] }[] {
  const scale = from / to;
  const reach = Math.max(1, scale);
  return Array.from({ length: to }, (_, index) => {
    const centre = (index + 0.5) * scale;
    const first = Math.max(0, Math.round(centre - reach));
    const end = Math.min(from, Math.round(centre + reach));
    const heights = Array.from({ length: end - first }, (_height, i) => Math.max(0, 1 - Math.abs(first + i + 0.5 - centre) / reach));
    const total = heights.reduce((sum, height) => sum + height, 0) || 1;
    return { first, shares: heights.map((height) => height / total) };
  });
}

export function resample({ width, height, numbers }: Plane, channels: number, newWidth: number, newHeight: number): Plane {
  const across = tents(width, newWidth);
  const narrowed = new Float32Array(newWidth * height * channels);
  for (let y = 0; y < height; y++) across.forEach(({ first, shares }, x) => {
    const to = (y * newWidth + x) * channels;
    for (let i = 0; i < shares.length; i++) {
      const from = (y * width + first + i) * channels;
      const share = shares[i] ?? 0;
      for (let channel = 0; channel < channels; channel++) narrowed[to + channel] = (narrowed[to + channel] ?? 0) + (numbers[from + channel] ?? 0) * share;
    }
  });
  const result = new Float32Array(newWidth * newHeight * channels);
  const row = newWidth * channels;
  tents(height, newHeight).forEach(({ first, shares }, y) => {
    for (let i = 0; i < shares.length; i++) {
      const from = (first + i) * row;
      const share = shares[i] ?? 0;
      for (let at = 0; at < row; at++) result[y * row + at] = (result[y * row + at] ?? 0) + (narrowed[from + at] ?? 0) * share;
    }
  });
  return { width: newWidth, height: newHeight, numbers: result };
}
