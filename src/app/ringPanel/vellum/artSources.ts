import type { App } from 'obsidian';
import { isAnimatedImage, isAnimatedImageFile } from '../../imageProcessing/animatedImages';
import { videoPosterBlob } from '../../pixi/mosaicCanvas/video/videoPoster';
import { isVideoArt } from '../../services/artStills';
import { extensionOf, formatOf } from '../../utils/assetFormats';
import { normalizeImagePath } from '../../utils/pathUtils';
import type { ArtSource } from './artReadings';
import type { TokenPreview } from '../../packages/components/asset-manager/token-creator/types';

/** Whether an upload is a video: by its type, else by its name, as a drop from the system often brings no type. */
const isVideoUpload = (file: File): boolean => file.type.startsWith('video/') || isVideoArt(file.name);

/** What of a creator's card its art is read from: its upload, else the edited token's whole art or picture in the vault. */
export interface CardArt {
  readonly file: File | null;
  readonly storedArt?: TokenPreview['storedArt'] | undefined;
  readonly artPath?: string | undefined;
}

/**
 * A creator card's art, named by `key`, the address the card shows it from: its upload, or an edited token's stored art;
 * null for a card with neither.
 */
export function cardArtSource(app: App, card: CardArt, key: string): ArtSource | null {
  const { file } = card;
  if (file) {
    return {
      key,
      load: async () => (isVideoUpload(file)
        ? { still: await videoPosterBlob(await file.arrayBuffer(), file.type || (formatOf(extensionOf(file.name))?.mime ?? 'video/webm')), moving: true }
        : { still: file, moving: await isAnimatedImageFile(file) }),
    };
  }
  const path = card.storedArt?.art.picture ?? card.artPath;
  return path ? { ...vaultArtSource(app, path), key } : null;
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
      return { still, moving: isAnimatedImage(bytes) };
    },
  };
}
