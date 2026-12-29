import type { App } from 'obsidian';
import type { ProcessedImage } from '../imageProcessing/imageProcessing';
import type { AssetService, TokenAsset } from './AssetService';
import { AssetThumbnailService } from './AssetThumbnailService';
import { GLOBAL_ASSETS_DIR } from './assetPaths';
import { ArtBatch, replaceStoredArt } from './storedArt';

/** A library token whose art is converted already (`convertTokenArt`); the art's paths come from writing it. */
export type ConvertedTokenRecord = Omit<TokenAsset, 'id' | 'createdAt' | 'modifiedAt' | 'type' | 'imagePath' | 'thumbnailPath'>;

/** Writes the converted art and its thumbnail and registers the token, as one `ArtBatch`. */
export async function saveConvertedToken(app: App, assets: AssetService, token: ConvertedTokenRecord, converted: ProcessedImage): Promise<TokenAsset> {
  const batch = new ArtBatch<never>(app, AssetThumbnailService.getInstance(app, assets));
  const art = await batch.write({ name: token.name, bytes: await converted.image.arrayBuffer(), thumbnail: converted.thumbnail });
  return batch.register(() => assets.addTokenAsset({ ...token, imagePath: art.imagePath, ...(art.thumbnailPath && { thumbnailPath: art.thumbnailPath }) }));
}

/** What `updateConvertedToken` changes on a token besides its art. */
export type TokenRecordChange = Partial<Pick<TokenAsset, 'name' | 'statblockPath' | 'tags' | 'playerCharacter'>>;

/**
 * Changes a library token in place, keeping its id, with `converted` as its new art written over
 * its art file as the token editor writes it (`replaceStoredArt`), so placed tokens and notes that
 * name the file show the new art. Art outside Atlas's assets folder is the user's own picture and
 * is never written over: the new art goes to a file of its own.
 */
export async function updateConvertedToken(app: App, assets: AssetService, token: TokenAsset, change: TokenRecordChange, converted: ProcessedImage | null): Promise<TokenAsset> {
  if (converted) {
    const thumbnails = AssetThumbnailService.getInstance(app, assets);
    const storedPath = token.imagePath.startsWith(`${GLOBAL_ASSETS_DIR}/`) ? token.imagePath : undefined;
    const art = { storedPath, name: change.name ?? token.name, bytes: await converted.image.arrayBuffer(), thumbnail: converted.thumbnail };
    await replaceStoredArt(app, thumbnails, art, async (stored) => {
      await assets.updateAsset(token.id, { ...change, imagePath: stored.imagePath, thumbnailPath: stored.thumbnailPath });
      return token.thumbnailPath;
    });
  } else {
    await assets.updateAsset(token.id, change);
  }
  const updated = await assets.getAssetById(token.id);
  if (updated?.type !== 'token') throw new Error(`The token ${token.id} went while it was changed.`);
  return updated;
}
