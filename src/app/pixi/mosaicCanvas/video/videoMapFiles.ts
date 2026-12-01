/** Which files are animated maps, which an import keeps byte for byte. */
import { extensionOf, extensionsTakenBy, mimeTypeIn, takesExtension } from '../../../utils/assetFormats';

/** What a file picker accepts to offer animated maps beside images. */
export const VIDEO_MAP_ACCEPT = extensionsTakenBy('video-map').map((extension) => `.${extension}`).join(',');

/** Largest video an import takes: the whole file is read into memory to be played. */
export const MAX_VIDEO_MAP_BYTES = 500 * 1024 * 1024;

/** Whether a vault path or file name names an animated map by its extension. */
export function isVideoMapPath(name: string): boolean {
  return takesExtension('video-map', extensionOf(name));
}

/** The MIME type a video map is played as. */
export function videoMimeType(name: string): string {
  return mimeTypeIn('video-map', extensionOf(name)) ?? 'video/mp4';
}

/** The extension a video map is stored under: its own, lower case. */
export function videoMapExtension(name: string): string {
  return extensionOf(name);
}
