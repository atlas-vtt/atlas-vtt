import { extensionOf, extensionsTakenBy, takesExtension, type AssetKind, type AssetPlace } from '../../../../utils/assetFormats';
import { isAnimatedImageFile } from '../../../../imageProcessing/animatedImages';
import type { CreatorMode } from './types';

/** Art a creator keeps as it is, byte for byte and never cropped: the token frames it as it plays. */
export type KeptArt = Exclude<AssetKind, 'still-image'>;

/** Where a creator of `mode` keeps a video as it is: an animated map, or a token's art. */
function videoPlace(mode: CreatorMode): AssetPlace {
  return mode === 'map' ? 'video-map' : 'token-video';
}

/** Whether a creator of `mode` takes the file `name` as a video. */
export function takesVideo(mode: CreatorMode, name: string): boolean {
  return takesExtension(videoPlace(mode), extensionOf(name));
}

/** What a file picker of a creator of `mode` accepts to offer videos beside images. */
export function videoAccept(mode: CreatorMode): string {
  return extensionsTakenBy(videoPlace(mode)).map((extension) => `.${extension}`).join(',');
}

/** Whether an upload is an animated image, read once per file: its conversions and its save all ask. */
const animated = new WeakMap<Blob, Promise<boolean>>();

/**
 * What a creator of `mode` keeps of `file` as it is: a video, or a token's animated image (GIF, WebP,
 * APNG), told by its content; null for art it converts. A map creator keeps no animated image.
 */
export async function keptArtOf(mode: CreatorMode, file: File): Promise<KeptArt | null> {
  if (takesVideo(mode, file.name)) return 'video';
  if (mode !== 'token') return null;
  let pending = animated.get(file);
  if (!pending) {
    pending = isAnimatedImageFile(file).catch(() => false);
    animated.set(file, pending);
  }
  return (await pending) ? 'animated-image' : null;
}
