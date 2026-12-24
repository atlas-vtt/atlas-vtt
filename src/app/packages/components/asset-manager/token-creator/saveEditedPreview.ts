import { type App } from 'obsidian';
import type { AssetService } from '../../../../services/AssetService';
import type { AssetThumbnailService } from '../../../../services/AssetThumbnailService';
import { replaceStoredArt, type StoredArt } from '../../../../services/storedArt';
import { transferAssets } from '../../../../services/assetTransfer/assetTransfer';
import type { ProcessedImage } from '../../../../imageProcessing/imageProcessing';
import { prebuildMosaicCanvasAt } from '../../../../pixi/mosaicCanvas/prebuildMosaicCanvas';
import { cropReset } from './cropMath';
import { prepareSaveImage, type SaveImageContext } from './prepareSaveImages';
import { storedImageFile } from './storedTokenImage';
import type { EditTokenInput, TokenPreview } from './types';
import { t } from '../../../../i18n';
import { showNotice } from '../../../../ui/notice';

export interface EditedPreviewSave extends SaveImageContext {
  app: App;
  assetService: AssetService;
  thumbnails: AssetThumbnailService;
  editToken: EditTokenInput;
  preview: TokenPreview;
  tags: string[];
  collectionId: string;
}

/**
 * An edit without an upload crops the stored image when zoom or position changed,
 * or the ring was just turned on (the stored image is then the whole artwork).
 */
function cropsStoredImage(preview: TokenPreview, editToken: EditTokenInput): boolean {
  if (preview.file) return false;
  const { imageScale, imagePosition } = preview;
  const initial = cropReset(preview);
  return (preview.showRing !== false && editToken.showRing === false) || imageScale !== initial.imageScale || imagePosition.x !== 0 || imagePosition.y !== 0;
}

/**
 * Updates the edited asset from its single preview, writing a new image only when one was
 * uploaded or the crop changed. Returns the number of assets saved (0 or 1).
 */
export async function saveEditedPreview(save: EditedPreviewSave): Promise<number> {
  const { app, assetService, thumbnails, editToken, preview, tags, collectionId, mode } = save;
  /** Names the edit in the asset's record, with the art that replaced its own; returns the thumbnail it named before. */
  const record = async (replaced?: StoredArt): Promise<string | undefined> => {
    const before = await assetService.getAssetById(editToken.id);
    await assetService.updateAsset(editToken.id, {
      name: preview.name, imagePath: replaced?.imagePath ?? editToken.imagePath ?? editToken.imageUrl,
      showRing: preview.showRing !== false, size: preview.size, tags: preview.tags ?? tags,
      ...(replaced && { thumbnailPath: replaced.thumbnailPath }),
    });
    return before?.type === 'token' || before?.type === 'map' ? before.thumbnailPath : undefined;
  };
  const source = preview.file ?? (cropsStoredImage(preview, editToken) ? await storedImageFile(app, editToken) : null);
  if (source) {
    let prepared: ProcessedImage;
    try {
      prepared = await prepareSaveImage(source, preview, save);
    } catch (error) {
      console.error(`[TokenCreator] Failed to optimize ${preview.name}:`, error);
      showNotice(t(`creator.${mode}.optimizeFailed`, { name: preview.name }));
      return 0;
    }
    const art = { storedPath: editToken.imagePath, name: preview.name, bytes: await prepared.image.arrayBuffer(), keptName: source.name, thumbnail: prepared.thumbnail };
    await replaceStoredArt(app, thumbnails, art, async (replaced) => {
      if (mode === 'map') prebuildMosaicCanvasAt(app, replaced.imagePath);
      return record(replaced);
    });
  } else {
    await record();
  }
  const stored = await assetService.getAssetById(editToken.id);
  if (stored && stored.collection !== collectionId) {
    await transferAssets(app, assetService, { assetIds: [editToken.id], targetCollectionId: collectionId, mode: 'move' });
  }
  return 1;
}
