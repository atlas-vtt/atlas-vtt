import type { RenderedImage } from '../source/pdfTypes';
import type { PictureSpec } from './protocol';

/**
 * Encodes a rendered PDF crop to PNG bytes inside the worker thread so the window thread never runs
 * `OffscreenCanvas.convertToBlob` during a batch token import. Pixels outside `(spec.x, spec.y)`
 * stay transparent when a ringed square reaches past its page edge.
 */
export async function encodeRenderedPicture(image: RenderedImage, spec: PictureSpec): Promise<ArrayBuffer> {
  if (typeof OffscreenCanvas === 'undefined') throw new Error('OffscreenCanvas is unavailable in the worker.');
  const canvas = new OffscreenCanvas(spec.width, spec.height);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('No drawing surface for the picture.');
  context.putImageData(new ImageData(new Uint8ClampedArray(image.rgba.buffer, image.rgba.byteOffset, image.rgba.byteLength), image.width, image.height), spec.x, spec.y);
  return (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer();
}
