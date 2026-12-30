import { rectHeight, rectWidth, type Rect } from '../../geometry/rect';
import type { RenderedImage } from '../../source/pdfTypes';
import { toImageBitmap } from '../../worker/imageBitmap';

/** `square` of `image` as a PNG `side` pixels wide; clear where the image ends. Lossless: Atlas converts it again. */
export async function encodeSquare(image: RenderedImage, square: Rect, side: number): Promise<ArrayBuffer> {
  const width = Math.max(1, Math.round(side));
  const scale = side / rectWidth(square);
  const height = Math.max(1, Math.round(rectHeight(square) * scale));
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('No drawing surface for the picture.');
  // Fast 1:1 sub-rectangle copy (used for `whole` pictures): avoids creating and drawing an intermediate ImageBitmap.
  const x0 = Math.round(square[0]);
  const y0 = Math.round(square[1]);
  if (Math.abs(scale - 1) < 1e-4 && x0 >= 0 && y0 >= 0 && x0 + width <= image.width && y0 + height <= image.height) {
    const cropped = new Uint8ClampedArray(width * height * 4);
    const srcStride = image.width * 4;
    const dstStride = width * 4;
    for (let y = 0; y < height; y++) {
      const from = (y0 + y) * srcStride + x0 * 4;
      cropped.set(image.rgba.subarray(from, from + dstStride), y * dstStride);
    }
    context.putImageData(new ImageData(cropped, width, height), 0, 0);
    return (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer();
  }
  const bitmap = await toImageBitmap(image);
  try {
    context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap, -square[0] * scale, -square[1] * scale, image.width * scale, image.height * scale);
  } finally {
    bitmap.close();
  }
  return (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer();
}
