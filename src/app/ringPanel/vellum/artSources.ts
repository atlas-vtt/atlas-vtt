import type { App } from 'obsidian';
import { isAnimatedImageFile } from '../../imageProcessing/animatedImages';
import { videoPosterBlob } from '../../pixi/mosaicCanvas/video/videoPoster';
import { isVideoArt } from '../../services/artStills';
import { formatOf } from '../../utils/assetFormats';
import { normalizeImagePath } from '../../utils/pathUtils';
import type { ArtSource } from './artReadings';
import type { TokenPreview } from '../../packages/components/asset-manager/token-creator/types';

/** Whether an upload moves: a video, or an animated picture. */
async function moves(file: Blob): Promise<boolean> {
  return file.type.startsWith('video/') || await isAnimatedImageFile(file);
}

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
      load: async () => (file.type.startsWith('video/')
        ? { still: await videoPosterBlob(await file.arrayBuffer(), file.type), moving: true }
        : { still: file, moving: await moves(file) }),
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
      return { still, moving: await isAnimatedImageFile(still) };
    },
  };
}
