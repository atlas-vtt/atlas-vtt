import type { GrayImage } from '../scanTypes';

/** A picture `factor` times as wide and as high, each pixel weighed from the four around its place. */
export function enlarged(image: GrayImage, factor: number): GrayImage {
  const width = Math.round(image.width * factor);
  const height = Math.round(image.height * factor);
  const data = new Uint8Array(width * height);
  // where a pixel of the large picture lies in the small one, and the two pixels it lies between
  const along = (at: number, length: number): { from: number; to: number; share: number } => {
    const place = Math.min(length - 1, Math.max(0, (at + 0.5) / factor - 0.5));
    const from = Math.floor(place);
    return { from, to: Math.min(length - 1, from + 1), share: place - from };
  };
  const columns = Array.from({ length: width }, (_, x) => along(x, image.width));
  for (let y = 0; y < height; y++) {
    const row = along(y, image.height);
    const upper = row.from * image.width;
    const lower = row.to * image.width;
    for (const [x, column] of columns.entries()) {
      const above = (image.data[upper + column.from] ?? 0) * (1 - column.share) + (image.data[upper + column.to] ?? 0) * column.share;
      const below = (image.data[lower + column.from] ?? 0) * (1 - column.share) + (image.data[lower + column.to] ?? 0) * column.share;
      data[y * width + x] = Math.round(above * (1 - row.share) + below * row.share);
    }
  }
  return { width, height, data };
}
