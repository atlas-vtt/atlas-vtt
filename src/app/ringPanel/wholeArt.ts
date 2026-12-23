import { imageDimensions } from '../imageProcessing/imageDimensions';
import { IMAGE_PRESETS, optimizeImage } from '../imageProcessing/imageProcessing';

/** The whole art a token keeps beside its cropped picture: never longer than this, so art can rise over its ring later. */
export const WHOLE_ART_PRESET = { maxWidth: 1024, maxHeight: 1024, quality: IMAGE_PRESETS.token.quality } as const;

export interface WholeArt {
  readonly bytes: ArrayBuffer;
  readonly width: number;
  readonly height: number;
}

/** The upload as the token keeps it whole: fit within `WHOLE_ART_PRESET`, converted in the image workers. */
export async function convertWholeArt(file: Blob, signal?: AbortSignal): Promise<WholeArt> {
  const { image } = await optimizeImage(file, WHOLE_ART_PRESET, { ...(signal && { signal }) });
  const size = await imageDimensions(image);
  if (!size) throw new Error('The whole art has no size');
  return { bytes: await image.arrayBuffer(), ...size };
}
