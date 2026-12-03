import type { App } from 'obsidian';
import type { ProcessedImage } from '../imageProcessing/imageProcessing';
import type { AssetService, TokenAsset } from './AssetService';
import { AssetThumbnailService } from './AssetThumbnailService';
import { ArtBatch } from './storedArt';

/** A library token whose art is converted already (`convertTokenArt`); the art's paths come from writing it. */
export type ConvertedTokenRecord = Omit<TokenAsset, 'id' | 'createdAt' | 'modifiedAt' | 'type' | 'imagePath' | 'thumbnailPath'>;

/** Writes the converted art and its thumbnail and registers the token, as one `ArtBatch`. */
export async function saveConvertedToken(app: App, assets: AssetService, token: ConvertedTokenRecord, converted: ProcessedImage): Promise<TokenAsset> {
  const batch = new ArtBatch<never>(app, AssetThumbnailService.getInstance(app, assets));
  const art = await batch.write({ name: token.name, bytes: await converted.image.arrayBuffer(), thumbnail: converted.thumbnail });
  return batch.register(() => assets.addTokenAsset({ ...token, imagePath: art.imagePath, ...(art.thumbnailPath && { thumbnailPath: art.thumbnailPath }) }));
}
