import { rectHeight, rectWidth, type Rect } from '../../geometry/rect';
import type { RenderedImage } from '../../source/pdfTypes';
import { toImageBitmap } from '../../worker/imageBitmap';

/** `square` of `image` as a PNG `side` pixels wide; clear where the image ends. Lossless: Atlas converts it again. */
export async function encodeSquare(image: RenderedImage, square: Rect, side: number): Promise<ArrayBuffer> {
  const scale = side / rectWidth(square);
  const canvas = new OffscreenCanvas(Math.max(1, Math.round(side)), Math.max(1, Math.round(rectHeight(square) * scale)));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('No drawing surface for the picture.');
  const bitmap = await toImageBitmap(image);
  try {
    context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap, -square[0] * scale, -square[1] * scale, image.width * scale, image.height * scale);
  } finally {
    bitmap.close();
  }
  return (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer();
}
