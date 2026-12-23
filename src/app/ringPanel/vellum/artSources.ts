import type { App } from 'obsidian';
import { isAnimatedImageFile } from '../../imageProcessing/animatedImages';
import { videoPosterBlob } from '../../pixi/mosaicCanvas/video/videoPoster';
import { isVideoArt } from '../../services/artStills';
import { formatOf } from '../../utils/assetFormats';
import { normalizeImagePath } from '../../utils/pathUtils';
import type { ArtSource } from './artReadings';

/** Whether an upload moves: a video, or an animated picture. */
async function moves(file: Blob): Promise<boolean> {
  return file.type.startsWith('video/') || await isAnimatedImageFile(file);
}

/** A creator card's art: the still it shows (`url`, its converted picture), and whether the upload it came from moves. */
export function cardArtSource(url: string, upload: File | null): ArtSource {
  return {
    key: url,
    load: async () => {
      const still = await (await fetch(url)).blob();
      return { still, moving: upload ? await moves(upload) : await moves(still) };
    },
  };
}

/** Art of the vault at `path`: a video's first frame stands for it. */
export function vaultArtSource(app: App, path: string): ArtSource {
  const file = app.vault.getFileByPath(normalizeImagePath(path));
  return {
    key: `vault:${file?.path ?? path}:${file?.stat.mtime ?? 0}`,
    load: async () => {
      if (!file) throw new Error(`${path} is not in the vault.`);
      const bytes = await app.vault.readBinary(file);
      const mime = formatOf(file.extension)?.mime ?? '';
      if (isVideoArt(file.path)) return { still: await videoPosterBlob(bytes, mime || 'video/mp4'), moving: true };
      const still = new Blob([bytes], { type: mime });
      return { still, moving: await isAnimatedImageFile(still) };
    },
  };
}
