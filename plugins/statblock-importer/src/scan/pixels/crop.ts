import type { GrayImage, Rect } from '../scanTypes';

/** The part of a picture inside a rectangle of whole pixels, as a picture of its own. */
export function crop(image: GrayImage, rect: Rect): GrayImage {
  const width = rect.x1 - rect.x0;
  const height = rect.y1 - rect.y0;
  const data = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const from = (rect.y0 + y) * image.width;
    data.set(image.data.subarray(from + rect.x0, from + rect.x1), y * width);
  }
  return { width, height, data };
}
