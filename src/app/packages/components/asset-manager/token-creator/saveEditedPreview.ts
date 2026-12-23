import { TFile, type App } from 'obsidian';
import type { AssetService } from '../../../../services/AssetService';
import type { AssetThumbnailService } from '../../../../services/AssetThumbnailService';
import { replaceStoredArt, type StoredArt } from '../../../../services/storedArt';
import { transferAssets } from '../../../../services/assetTransfer/assetTransfer';
import type { ProcessedImage } from '../../../../imageProcessing/imageProcessing';
import { prebuildMosaicCanvasAt } from '../../../../pixi/mosaicCanvas/prebuildMosaicCanvas';
import { cropReset } from './cropMath';
import { keptArtOf } from './creatorKeptArt';
import { prepareSaveImage, type SaveImageContext } from './prepareSaveImages';
import { storedImageFile } from './storedTokenImage';
import type { EditTokenInput, TokenPreview } from './types';
import { t } from '../../../../i18n';
import { setLibraryTokenLook } from '../../../../services/tokenRingSync';
import { ringSwitch } from '../../../../ringPanel/ringPanelModel';
import { convertWholeArt } from '../../../../ringPanel/wholeArt';
import { cardArt } from '../../../../ringPanel/cardArt';
import { writeLookPicture } from '../../../../services/storedArt';
import { storedArtExtension } from '../../../../services/assetImageFiles';
import type { LookArt, TokenLook } from '../../../../tokenLooks/lookTypes';
import { showNotice } from '../../../../ui/notice';
import { cardSaved } from '../../../../api/apiCardEdits';
import { trashVaultItems } from '../../../../utils/trashVaultItem';
import { HeldPictureStore } from '../../../../ringPanel/heldPictures';
import { storeBackgroundPicture, storePluginPicture } from '../../../../ringPanel/backgroundPicture';
import { trashReplacedLookPictures } from '../../../../services/tokenLooks/replacedLookPictures';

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
 * The look an edit saves: what the panel set, with the whole art kept where the picture and its crop
 * stayed as they were, new where a picture was chosen, and none where only the stored crop changed
 * (the cropped picture is then what is drawn). Pictures the panel held are stored with it. `written`
 * names every file it wrote, for a record that fails to take back.
 */
async function editedLook(save: EditedPreviewSave, cropped: boolean, written: string[]): Promise<TokenLook | undefined> {
  const { app, preview, editToken } = save;
  const { art: _art, ...chosen } = preview.look ?? {};
  let art: LookArt | undefined = cropped ? undefined : editToken.look?.art;
  if (preview.file && !await keptArtOf('token', preview.file)) {
    try {
      const whole = await convertWholeArt(preview.file);
      const path = await writeLookPicture(app, preview.name, whole.bytes, storedArtExtension(whole.bytes));
      written.push(path);
      art = cardArt(path, preview.imageScale, preview.imagePosition, whole, preview.showRing !== false);
    } catch (error) {
      console.warn(`[TokenCreator] ${preview.name} is saved without its whole art`, error);
      art = undefined;
    }
  }
  const kept = async (path: Promise<string>): Promise<string> => {
    written.push(await path);
    return path;
  };
  const held = new HeldPictureStore({
    background: (file) => kept(storeBackgroundPicture(app, file)),
    asItIs: (file, name) => kept(storePluginPicture(app, file, name)),
  });
  const look: TokenLook = await held.look({ ...chosen, ...(art && { art }) }, preview.name);
  return Object.keys(look).length > 0 ? look : undefined;
}

/** Trashes the files an edit wrote for a record that was not saved. */
async function takeBack(app: App, written: readonly string[]): Promise<void> {
  const files = written.flatMap((path) => {
    const file = app.vault.getAbstractFileByPath(path);
    return file instanceof TFile ? [file] : [];
  });
  await trashVaultItems(app, files, (file, error) => {
    if (error) console.error('[TokenCreator] Could not take back a picture of an edit that was not saved:', file.path, error);
  });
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
      size: preview.size, tags: preview.tags ?? tags,
      ...(replaced && { thumbnailPath: replaced.thumbnailPath }),
    });
    if (mode === 'token') {
      const written: string[] = [];
      const look = await editedLook(save, cropped, written);
      // Through the ring sync, which keeps the switch older versions read true on the token and its copies on maps.
      try {
        await setLibraryTokenLook(app, { id: editToken.id, imagePath: replaced?.imagePath ?? editToken.imagePath ?? editToken.imageUrl }, look, ringSwitch(look, preview.showRing));
      } catch (error) {
        await takeBack(app, written);
        throw error;
      }
      if (before?.type === 'token') await trashReplacedLookPictures(app, assetService, before, look);
    }
    return before?.type === 'token' || before?.type === 'map' ? before.thumbnailPath : undefined;
  };
  const cropped = cropsStoredImage(preview, editToken);
  const source = preview.file ?? (cropped ? await storedImageFile(app, editToken) : null);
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
  cardSaved(preview.id, editToken.id);
  const stored = await assetService.getAssetById(editToken.id);
  if (stored && stored.collection !== collectionId) {
    await transferAssets(app, assetService, { assetIds: [editToken.id], targetCollectionId: collectionId, mode: 'move' });
  }
  return 1;
}
