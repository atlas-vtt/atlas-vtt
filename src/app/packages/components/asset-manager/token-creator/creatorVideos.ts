import { extensionOf, extensionsTakenBy, takesExtension, type AssetPlace } from '../../../../utils/assetFormats';
import type { CreatorMode } from './types';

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
