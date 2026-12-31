import { rectHeight, rectWidth, type Rect } from '../../geometry/rect';
import type { RenderedImage } from '../../source/pdfTypes';
import { toImageBitmap } from '../../worker/imageBitmap';

function subRgba(image: RenderedImage, x0: number, y0: number, width: number, height: number): Uint8ClampedArray<ArrayBuffer> {
  const cropped = new Uint8ClampedArray(width * height * 4);
  const srcStride = image.width * 4;
  const dstStride = width * 4;
  for (let y = 0; y < height; y++) {
    const from = (y0 + y) * srcStride + x0 * 4;
    cropped.set(image.rgba.subarray(from, from + dstStride), y * dstStride);
  }
  return cropped;
}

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
    context.putImageData(new ImageData(subRgba(image, x0, y0, width, height), width, height), 0, 0);
    return (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer();
  }
  // Crop the source image around `square` (+4 px resampling margin) so 2x fine images don't upload 75% empty border pixels.
  const sx0 = Math.max(0, Math.floor(square[0]) - 4);
  const sy0 = Math.max(0, Math.floor(square[1]) - 4);
  const sx1 = Math.min(image.width, Math.ceil(square[2]) + 4);
  const sy1 = Math.min(image.height, Math.ceil(square[3]) + 4);
  if (sx1 <= sx0 || sy1 <= sy0) return (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer();
  const sw = sx1 - sx0;
  const sh = sy1 - sy0;
  const cropSource = sw * sh < image.width * image.height * 0.7;
  const source: RenderedImage = cropSource ? { width: sw, height: sh, rgba: subRgba(image, sx0, sy0, sw, sh) } : image;
  const ox = cropSource ? sx0 : 0;
  const oy = cropSource ? sy0 : 0;
  const bitmap = await toImageBitmap(source);
  try {
    context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap, (ox - square[0]) * scale, (oy - square[1]) * scale, source.width * scale, source.height * scale);
  } finally {
    bitmap.close();
  }
  return (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer();
}
