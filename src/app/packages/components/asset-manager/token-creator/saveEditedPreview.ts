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
import { HeldPictureStore } from '../../../../ringPanel/heldPictures';
import { storeBackgroundPicture, storePluginPicture, takeBack } from '../../../../ringPanel/backgroundPicture';
import { trashReplacedLookPictures } from '../../../../services/tokenLooks/replacedLookPictures';
import { withSavedVellum, type CardVellumSave } from '../../../../ringPanel/vellum/savedVellum';
import { cutOutStoredArt, editedVellumPlan, vellumChanged } from '../../../../ringPanel/vellum/editedVellum';

export interface EditedPreviewSave extends SaveImageContext {
  app: App;
  assetService: AssetService;
  thumbnails: AssetThumbnailService;
  editToken: EditTokenInput;
  preview: TokenPreview;
  tags: string[];
  collectionId: string;
  /** Whether the card shows a ring (`cardFramed`): its picture is then cropped to the circle. */
  framed: boolean;
}

/**
 * An edit without an upload crops the stored image when zoom or position changed,
 * or the ring was just turned on (the stored image is then the whole artwork).
 */
function cropsStoredImage(preview: TokenPreview, editToken: EditTokenInput, framed: boolean): boolean {
  if (preview.file) return false;
  const { imageScale, imagePosition } = preview;
  const initial = cropReset(preview, framed);
  return (framed && editToken.showRing === false) || imageScale !== initial.imageScale || imagePosition.x !== 0 || imagePosition.y !== 0;
}

/**
 * The look an edit saves: what the panel set, with the whole art kept where the picture and its crop
 * stayed as they were, new where a picture was chosen, and none where only the stored crop changed
 * (the cropped picture is then what is drawn). Pictures the panel held are stored with it. `written`
 * names every file it wrote, for a record that fails to take back.
 */
async function editedLook(save: EditedPreviewSave, cropped: boolean, written: string[], vellum: CardVellumSave | null): Promise<TokenLook | undefined> {
  const { app, preview, editToken } = save;
  const { art: _art, ...chosen } = preview.look ?? {};
  let art: LookArt | undefined = cropped ? undefined : editToken.look?.art;
  let wholeBytes: ArrayBuffer | null = null;
  if (art && vellum?.cutPaper && !preview.file) {
    art = await cutOutStoredArt(app, art, preview.name, written);
  }
  if (preview.file && !await keptArtOf('token', preview.file)) {
    try {
      const whole = await convertWholeArt(preview.file, undefined, vellum?.cutPaper ?? false);
      wholeBytes = whole.bytes;
      const path = await writeLookPicture(app, preview.name, whole.bytes, storedArtExtension(whole.bytes));
      written.push(path);
      art = cardArt(path, preview.imageScale, preview.imagePosition, whole, save.framed);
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
  const withVellum = await withSavedVellum(app, {
    look: Object.keys(look).length > 0 ? look : undefined, showRing: save.framed, name: preview.name,
    art: { still: vellum ? await vellumStill(app, art, wholeBytes, editToken).catch(() => new Blob()) : new Blob(), moving: false },
  }, vellum, (name, bytes) => kept(writeLookPicture(app, name, bytes, storedArtExtension(bytes))));
  return withVellum;
}

/** The art an edited token's vellum is made from: its whole art as it is saved, else its stored picture. */
async function vellumStill(app: App, art: LookArt | undefined, wholeBytes: ArrayBuffer | null, editToken: EditTokenInput): Promise<Blob> {
  if (wholeBytes) return new Blob([wholeBytes]);
  const file = app.vault.getAbstractFileByPath(art?.picture ?? editToken.imagePath ?? '');
  return file instanceof TFile ? new Blob([await app.vault.readBinary(file)]) : Promise.reject(new Error('The token has no art to lay vellum behind.'));
}

/**
 * Updates the edited asset from its single preview, writing a new image only when one was
 * uploaded or the crop changed. Returns the number of assets saved (0 or 1). The pictures of its
 * look are stored first: where one fails, nothing of the edit is saved and the error reaches the caller.
 */
export async function saveEditedPreview(save: EditedPreviewSave): Promise<number> {
  const { app, assetService, thumbnails, editToken, preview, tags, collectionId, mode } = save;
  const cropped = cropsStoredImage(preview, editToken, save.framed);
  const vellum = mode === 'token' ? await editedVellumPlan(app, preview, save.framed, vellumChanged(preview, editToken, cropped)) : null;
  const written: string[] = [];
  let look: TokenLook | undefined;
  try {
    look = mode === 'token' ? await editedLook(save, cropped, written, vellum) : undefined;
  } catch (error) {
    await takeBack(app, written);
    throw error;
  }
  let lookStored = false;
  /** Names the edit in the asset's record, with the art that replaced its own; returns the thumbnail it named before. */
  const record = async (replaced?: StoredArt): Promise<string | undefined> => {
    const before = await assetService.getAssetById(editToken.id);
    await assetService.updateAsset(editToken.id, {
      name: preview.name, imagePath: replaced?.imagePath ?? editToken.imagePath ?? editToken.imageUrl,
      size: preview.size, tags: preview.tags ?? tags,
      ...(replaced && { thumbnailPath: replaced.thumbnailPath }),
    });
    if (mode === 'token') {
      // Through the ring sync, which keeps the switch older versions read true on the token and its copies on maps.
      await setLibraryTokenLook(app, { id: editToken.id, imagePath: replaced?.imagePath ?? editToken.imagePath ?? editToken.imageUrl }, look, ringSwitch(look, preview.showRing));
      lookStored = true;
      if (before?.type === 'token') await trashReplacedLookPictures(app, assetService, before, look);
    }
    return before?.type === 'token' || before?.type === 'map' ? before.thumbnailPath : undefined;
  };
  try {
    const source = preview.file ?? (cropped || vellum?.cutPaper ? await storedImageFile(app, editToken) : null);
    if (source) {
      let prepared: ProcessedImage;
      try {
        prepared = await prepareSaveImage(source, preview, save.framed, save, undefined, vellum?.cutPaper ?? false);
      } catch (error) {
        console.error(`[TokenCreator] Failed to optimize ${preview.name}:`, error);
        showNotice(t(`creator.${mode}.optimizeFailed`, { name: preview.name }));
        await takeBack(app, written);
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
  } catch (error) {
    // Pictures of a look that was never stored belong to nothing.
    if (!lookStored) await takeBack(app, written);
    throw error;
  }
  cardSaved(preview.id, editToken.id);
  const stored = await assetService.getAssetById(editToken.id);
  if (stored && stored.collection !== collectionId) {
    await transferAssets(app, assetService, { assetIds: [editToken.id], targetCollectionId: collectionId, mode: 'move' });
  }
  return 1;
}
