import { getLocale, t } from '../../i18n';
import { imageMimeType } from '../../imageProcessing/imageDimensions';
import { renderThumbnail, type ProcessedImage, type ThumbnailSpec } from '../../imageProcessing/imageProcessing';
import { MAX_VIDEO_MAP_BYTES, videoMimeType } from '../../pixi/mosaicCanvas/video/videoMapFiles';
import { videoPosterBlob } from '../../pixi/mosaicCanvas/video/videoPoster';
import { deviceProfile } from '../../platform/deviceProfile';
import { formatByteSize } from '../../utils/fileSize';

/** Why a video cannot become an animated map or a token's art, in words for the player: its card shows them. */
export class VideoMapRefusedError extends Error {}

let lastPoster: Promise<unknown> = Promise.resolve();

/** Each first frame takes a video player of its own, of which a browser has few: a batch opens them one at a time. */
function oneAtATime<T>(run: () => Promise<T>): Promise<T> {
  const result = lastPoster.then(run, run);
  lastPoster = result.catch(() => undefined);
  return result;
}

/** What a video may be where it is taken, and why it is refused, in words for the player. */
interface VideoUse {
  readonly maxBytes: number;
  tooLarge(size: string): string;
  readonly unplayable: string;
}

/** An animated map: a tablet holds less of a video than a map may be. */
const MAP_USE = (): VideoUse => ({
  maxBytes: Math.min(MAX_VIDEO_MAP_BYTES, deviceProfile().budgets.videoMapBytes),
  tooLarge: (size) => t('videoMap.tooLarge', { size }),
  unplayable: t('videoMap.unplayable'),
});

/** A token's art, played as the device's budget lets it (`tokenVideoBytes`). */
const TOKEN_USE = (): VideoUse => ({
  maxBytes: deviceProfile().budgets.tokenVideoBytes,
  tooLarge: (size) => t('videoMap.tokenTooLarge', { size }),
  unplayable: t('videoMap.tokenUnplayable'),
});

function refuseOverBudget(file: File, use: VideoUse, signal?: AbortSignal): void {
  signal?.throwIfAborted();
  if (file.size > use.maxBytes) throw new VideoMapRefusedError(use.tooLarge(formatByteSize(use.maxBytes, getLocale())));
}

async function posterOf(file: File, use: VideoUse, signal?: AbortSignal): Promise<Blob> {
  refuseOverBudget(file, use, signal);
  try {
    return await videoPosterBlob(file, videoMimeType(file.name));
  } catch (error) {
    console.warn(`[Atlas] ${file.name} cannot be played here`, error);
    throw new VideoMapRefusedError(use.unplayable);
  }
}

/**
 * A video as the map creator takes it: the file itself, stored byte for byte (a browser cannot
 * encode video well, and players notice), once it played here, with a card and a thumbnail made of
 * its first frame. Without a thumbnail the background pass makes one later.
 */
export function convertVideoMap(file: File, specs: { thumbnail: ThumbnailSpec; preview: ThumbnailSpec }, signal?: AbortSignal): Promise<ProcessedImage> {
  return convertVideo(file, specs, MAP_USE(), signal);
}

/** A video as the token creator takes it: kept as it is, as an animated map is, within the token budget. */
export function convertTokenVideo(file: File, specs: { thumbnail: ThumbnailSpec; preview: ThumbnailSpec }, signal?: AbortSignal): Promise<ProcessedImage> {
  return convertVideo(file, specs, TOKEN_USE(), signal);
}

/**
 * An animated image as the token creator takes it: kept as it is within the budget a token's video
 * has, with a thumbnail of its first frame. Its card shows the file itself, which moves in an image
 * as it does everywhere outside the map; one too large to decode is refused by its thumbnail.
 */
export async function convertTokenAnimation(file: File, thumbnail: ThumbnailSpec, signal?: AbortSignal): Promise<ProcessedImage> {
  refuseOverBudget(file, TOKEN_USE(), signal);
  const bytes = await renderThumbnail(file, thumbnail, { ...(signal && { signal }) });
  return { image: file, thumbnail: new Blob([bytes], { type: imageMimeType(bytes) }), preview: null, sourcePreview: null };
}

async function convertVideo(file: File, specs: { thumbnail: ThumbnailSpec; preview: ThumbnailSpec }, use: VideoUse, signal?: AbortSignal): Promise<ProcessedImage> {
  const poster = await oneAtATime(() => posterOf(file, use, signal));
  const small = (spec: ThumbnailSpec): Promise<Blob | null> => renderThumbnail(poster, spec, { ...(signal && { signal }) })
    .then((bytes) => new Blob([bytes], { type: imageMimeType(bytes) }))
    .catch((error: unknown) => {
      console.warn(`[Atlas] No small copy was made of ${file.name}`, error);
      return null;
    });
  const [preview, thumbnail] = await Promise.all([small(specs.preview), small(specs.thumbnail)]);
  return { image: file, thumbnail, preview: preview ?? poster, sourcePreview: null };
}
