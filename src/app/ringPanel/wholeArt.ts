import { imageDimensions } from '../imageProcessing/imageDimensions';
import { IMAGE_PRESETS, optimizeImage, renderFramedImage } from '../imageProcessing/imageProcessing';
import { fitWithin } from '../imageProcessing/imageLayout';

/** The whole art a token keeps beside its cropped picture: never longer than this, so art can rise over its ring later. */
export const WHOLE_ART_PRESET = { maxWidth: 1024, maxHeight: 1024, quality: IMAGE_PRESETS.token.quality } as const;

export interface WholeArt {
  readonly bytes: ArrayBuffer;
  readonly width: number;
  readonly height: number;
}

/** The whole of an upload in a square, cut out of its paper: the art lies in it as large as it fits, in its middle. */
const CUT_OUT_WHOLE = { centerX: 0.5, centerY: 0.5, width: 1, fit: 'contain' as const };

/**
 * The upload as the token keeps it whole: fit within `WHOLE_ART_PRESET`, converted in the image workers. Cut out of its
 * paper (`cutOut`, for vellum chosen by hand) it is a square, transparent around the art, and its size is the art's: the
 * art lies in that square as large and where the art of that size would lie.
 */
export async function convertWholeArt(file: Blob, signal?: AbortSignal, cutOut = false): Promise<WholeArt> {
  if (cutOut) {
    const natural = await imageDimensions(file);
    const { image } = await renderFramedImage(file, CUT_OUT_WHOLE, { minSize: 1, maxSize: WHOLE_ART_PRESET.maxWidth, quality: WHOLE_ART_PRESET.quality, keyPaper: true, ...(signal && { signal }) });
    if (!natural) throw new Error('The whole art has no size');
    return { bytes: await image.arrayBuffer(), ...fitWithin(natural, WHOLE_ART_PRESET.maxWidth, WHOLE_ART_PRESET.maxHeight) };
  }
  const { image } = await optimizeImage(file, WHOLE_ART_PRESET, { ...(signal && { signal }) });
  const size = await imageDimensions(image);
  if (!size) throw new Error('The whole art has no size');
  return { bytes: await image.arrayBuffer(), ...size };
}
