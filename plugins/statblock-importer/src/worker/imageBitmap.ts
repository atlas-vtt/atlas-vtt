import type { RenderedImage } from '../source/pdfTypes';

/**
 * Pixels as an `ImageBitmap`, for transfer to the main thread. `RenderedImage` holds straight
 * (not premultiplied) sRGB RGBA, which is what `ImageData` is.
 */
export function toImageBitmap(image: RenderedImage): Promise<ImageBitmap> {
  return createImageBitmap(new ImageData(image.rgba, image.width, image.height));
}
