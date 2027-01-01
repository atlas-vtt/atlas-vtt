import type { ProcessedImage } from '../../../../imageProcessing/imageProcessing';
import { cropReset } from './cropMath';
import { cropTokenImage, optimizeUpload } from './tokenImages';
import { keptArtOf } from './creatorKeptArt';
import type { CreatorMode, TokenPreview } from './types';
import type { PreviewConversionKind } from './creatorDraft';

export interface SaveImageContext {
  mode: CreatorMode;
  /** The background conversion of a preview, if it produced `kind`. */
  waitForOptimized: (id: string, kind: PreviewConversionKind) => Promise<ProcessedImage | undefined>;
}

/** Whether a card's crop is the one made of every image ahead of time; one a plugin laid in the ring is not. */
export function isUntouchedCrop(preview: TokenPreview, framed: boolean): boolean {
  const { imageScale, imagePosition } = cropReset({ ...preview, framing: undefined }, framed);
  return preview.imageScale === imageScale && preview.imagePosition.x === imagePosition.x && preview.imagePosition.y === imagePosition.y;
}

/**
 * The image a preview saves: a framed token (`framed`, `cardFramed`) cropped as the card shows it, a map
 * or untouched unframed token whole, kept art (`keptArtOf`) as it is. Edited
 * unframed art fills a square at its chosen scale. The background conversion is
 * reused when it made exactly that (an untouched crop, the whole image), so the
 * upload is decoded once; otherwise the image is converted now.
 */
export async function prepareSaveImage(file: File, preview: TokenPreview, framed: boolean, context: SaveImageContext, signal?: AbortSignal, cutOut = false): Promise<ProcessedImage> {
  if (await keptArtOf(context.mode, file)) return (await context.waitForOptimized(preview.id, 'whole')) ?? optimizeUpload(file, context.mode, { signal, thumbnail: true });
  // Art cut out of its paper for vellum chosen by hand: no conversion made ahead of time is that.
  if (cutOut && context.mode === 'token') return cropTokenImage(file, preview.imageScale, preview.imagePosition, signal, false, framed, true);
  if (context.mode === 'token' && !framed && !isUntouchedCrop(preview, framed)) {
    return cropTokenImage(file, preview.imageScale, preview.imagePosition, signal, false, false);
  }
  if (context.mode === 'token' && framed) {
    const background = isUntouchedCrop(preview, framed) ? await context.waitForOptimized(preview.id, 'default-crop') : undefined;
    return background ?? cropTokenImage(file, preview.imageScale, preview.imagePosition, signal);
  }
  return (await context.waitForOptimized(preview.id, 'whole')) ?? optimizeUpload(file, context.mode, { signal, thumbnail: true });
}

/**
 * Starts preparing every preview's image at once; the image workers bound how
 * many run together, and the caller registers assets in order as they finish.
 */
export function prepareSaveImages(
  previews: readonly TokenPreview[], framed: (preview: TokenPreview) => boolean, context: SaveImageContext, signal: AbortSignal,
  cutOut: (preview: TokenPreview) => Promise<boolean> = () => Promise.resolve(false),
): Map<string, Promise<ProcessedImage>> {
  const prepared = new Map<string, Promise<ProcessedImage>>();
  for (const preview of previews) {
    const file = preview.file;
    if (!file) continue;
    const image = cutOut(preview).then((cut) => prepareSaveImage(file, preview, framed(preview), context, signal, cut));
    // Failures surface when the caller awaits this preview; previews it never reaches must not raise unhandled rejections.
    image.catch(() => undefined);
    prepared.set(preview.id, image);
  }
  return prepared;
}
