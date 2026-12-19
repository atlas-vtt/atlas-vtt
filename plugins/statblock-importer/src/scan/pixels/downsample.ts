import type { GrayImage } from '../scanTypes';

/** For each pixel of a row or column: the smaller pixel it falls into, and the share of it that does (the rest falls into the next). */
interface Fall {
  readonly into: Int32Array;
  readonly share: Float32Array;
  /** How much of the larger picture each smaller pixel covers; less than the factor only at the far end. */
  readonly covered: Float32Array;
}

function fallOf(size: number, smaller: number, factor: number): Fall {
  const into = new Int32Array(size);
  const share = new Float32Array(size);
  const covered = new Float32Array(smaller);
  const last = smaller - 1;
  for (let i = 0; i < size; i++) {
    const at = Math.min(last, Math.floor(i / factor));
    const boundary = (at + 1) * factor;
    const first = at === last || boundary >= i + 1 ? 1 : boundary - i;
    into[i] = at;
    share[i] = first;
    covered[at] = (covered[at] ?? 0) + first;
    if (first < 1) covered[at + 1] = (covered[at + 1] ?? 0) + 1 - first;
  }
  return { into, share, covered };
}

/**
 * The picture made `width` pixels wide by averaging: each pixel of the result is the mean of the
 * area it covers in the original, pixels on its border counted by the share that lies inside. Both
 * directions shrink by the same factor, so a place in the result is that place in the original
 * divided by `image.width / width`. A picture that is no wider than asked for is returned as it is.
 */
export function downsample(image: GrayImage, width: number): GrayImage {
  if (width >= image.width) return image;
  const factor = image.width / width;
  const height = Math.max(1, Math.ceil(image.height / factor - 1e-9));
  const columns = fallOf(image.width, width, factor);
  const rows = fallOf(image.height, height, factor);
  const sums = new Float64Array(width * height);
  const row = new Float64Array(width);
  for (let y = 0; y < image.height; y++) {
    row.fill(0);
    const from = y * image.width;
    for (let x = 0; x < image.width; x++) {
      const value = image.data[from + x] ?? 0;
      const at = columns.into[x] ?? 0;
      const share = columns.share[x] ?? 1;
      row[at] = (row[at] ?? 0) + value * share;
      if (share < 1) row[at + 1] = (row[at + 1] ?? 0) + value * (1 - share);
    }
    const into = (rows.into[y] ?? 0) * width;
    const share = rows.share[y] ?? 1;
    for (let x = 0; x < width; x++) {
      const value = row[x] ?? 0;
      sums[into + x] = (sums[into + x] ?? 0) + value * share;
      if (share < 1) sums[into + width + x] = (sums[into + width + x] ?? 0) + value * (1 - share);
    }
  }
  const data = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const tall = rows.covered[y] ?? factor;
    for (let x = 0; x < width; x++) data[y * width + x] = Math.round((sums[y * width + x] ?? 0) / (tall * (columns.covered[x] ?? factor)));
  }
  return { width, height, data };
}
