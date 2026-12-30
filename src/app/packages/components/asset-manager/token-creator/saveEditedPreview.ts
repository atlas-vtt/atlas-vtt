import type { App } from 'obsidian';
import type { AssetService, AssetUpdates, TokenAsset } from '../../../../services/AssetService';
import type { AssetThumbnailService } from '../../../../services/AssetThumbnailService';
import { replaceStoredArt, type StoredArt } from '../../../../services/storedArt';
import type { ProcessedImage } from '../../../../imageProcessing/imageProcessing';
import { prebuildMosaicCanvasAt } from '../../../../pixi/mosaicCanvas/prebuildMosaicCanvas';
import { cropReset } from './cropMath';
import { editedFields, type TriedRecord } from './editedOverRecord';
import { keptArtOf } from './creatorKeptArt';
import { prepareSaveImage, type SaveImageContext } from './prepareSaveImages';
import { storedImageFile } from './storedTokenImage';
import type { EditTokenInput, TokenPreview } from './types';
import { t } from '../../../../i18n';
import type { TokenRingSwitch } from '../../../../services/tokenRingSync';
import { ringDefaultsOf } from '../../../../ringPanel/cardFrame';
import { ringSwitch } from '../../../../ringPanel/ringPanelModel';
import { convertWholeArt } from '../../../../ringPanel/wholeArt';
import { cardArt } from '../../../../ringPanel/cardArt';
import { writeLookPicture } from '../../../../services/storedArt';
import { storedArtExtension } from '../../../../services/assetImageFiles';
import type { LookArt, TokenLook } from '../../../../tokenLooks/lookTypes';
import { showNotice } from '../../../../ui/notice';
import type { HeldPictureStore } from '../../../../ringPanel/heldPictures';
import { withSavedVellum, type CardVellumSave } from '../../../../ringPanel/vellum/savedVellum';
import { editedVellumPlan, vellumChanged } from '../../../../ringPanel/vellum/editedVellum';
import type { ArtStill } from '../../../../ringPanel/vellum/artReadings';
import { cardArtSource, vaultArtSource } from '../../../../ringPanel/vellum/artSources';

export interface EditedPreviewSave extends SaveImageContext {
  app: App;
  assetService: AssetService;
  thumbnails: AssetThumbnailService;
  editToken: EditTokenInput;
  preview: TokenPreview;
  tags: string[];
  /** Look pictures the save wrote, and the tokens as they were before it: whose they are is settled once every record is stored. */
  written: string[];
  replaced: TokenAsset[];
  /** Tokens whose ring switch flipped, synced to placed copies together once every record is stored. */
  ringSwitches: TokenRingSwitch[];
  /** An earlier try to write this token's record failed: the library may hold it as it was to be, its file and its copies on maps not. */
  again: boolean;
  /** What the last try that failed gave the record, where it got that far. */
  tried: TriedRecord | undefined;
  /** Told of what this try gives the record, before it is stored. */
  onTry: (updates: TriedRecord) => void;
  /** Told of every record that was changed. */
  onChanged: () => void;
  /** Stores the pictures the panel held for this save's looks. */
  held: HeldPictureStore;
  /** Runs what replaces files and records after that of the previews before it. */
  inTurn: <T>(task: () => Promise<T>) => Promise<T>;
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
  return (framed && editToken.showRing === false) || imageScale !== initial.imageScale || imagePosition.x !== initial.imagePosition.x || imagePosition.y !== initial.imagePosition.y;
}

/** Whether no field of the card was changed; its crop is told by `cropsStoredImage`. */
function asOpened(preview: TokenPreview, editToken: EditTokenInput): boolean {
  const fields = ({ name, tags, size, look, showRing = true }: Pick<TokenPreview, 'name' | 'tags' | 'size' | 'look' | 'showRing'>): string => JSON.stringify([name, tags, size, look, showRing]);
  return preview.file === null && fields(preview) === fields(editToken);
}

/** The art an edit stores, read and converted before anything is written. */
interface EditedArt {
  /** What the new picture is made from (an upload, or the stored whole art, else the stored picture, for a crop or a cut); null keeps the stored one. */
  readonly source: File | null;
  /** The token's new picture, made from `source`. */
  readonly prepared: ProcessedImage | null;
  /** `source` is kept as it is (a video, an animated picture). */
  readonly kept: boolean;
  /** New whole art, and where in the look it lies once written; null where the edit makes none. */
  readonly whole: { readonly bytes: ArrayBuffer; readonly art: (path: string) => LookArt } | null;
}

/**
 * Reads and converts what an edit stores: the token's picture where an upload, a crop or a cut out of its paper makes
 * one anew, and its whole art where a picture was chosen or the stored one is cut out of its paper. Null where the
 * picture cannot be converted, which it tells.
 */
async function readEditedArt(save: EditedPreviewSave, cropped: boolean, cutPaper: boolean): Promise<EditedArt | null> {
  const { app, preview, editToken, mode } = save;
  const stored = editToken.look?.art;
  const wholeSize = preview.storedArt?.size;
  const source = preview.file ?? (cropped || cutPaper ? await storedImageFile(app, editToken, wholeSize ? stored?.picture : undefined) : null);
  let prepared: ProcessedImage | null = null;
  try {
    prepared = source ? await prepareSaveImage(source, preview, save.framed, save, undefined, cutPaper) : null;
  } catch (error) {
    console.error(`[TokenCreator] Failed to optimize ${preview.name}:`, error);
    showNotice(t(`creator.${mode}.optimizeFailed`, { name: preview.name }));
    return null;
  }
  const kept = source !== null && await keptArtOf(mode, source) !== null;
  let whole: EditedArt['whole'] = null;
  if (mode === 'token' && preview.file && !kept) {
    try {
      const converted = await convertWholeArt(preview.file, undefined, cutPaper);
      whole = { bytes: converted.bytes, art: (path) => cardArt(path, preview.imageScale, preview.imagePosition, converted, save.framed) };
    } catch (error) {
      console.warn(`[TokenCreator] ${preview.name} is saved without its whole art`, error);
    }
  } else if (mode === 'token' && !preview.file && (!cropped || wholeSize) && cutPaper && stored) {
    const file = app.vault.getFileByPath(stored.picture);
    if (file) {
      const cut = await convertWholeArt(new Blob([await app.vault.readBinary(file)]), undefined, true);
      whole = { bytes: cut.bytes, art: (path) => movedArt(save, cropped, path) ?? { ...stored, picture: path } };
    }
  }
  return { source, prepared, kept, whole };
}

/** The stored whole art at `picture` where the card moved or zoomed it to; undefined where it stayed, or the card works on the crop alone. */
function movedArt({ preview, framed }: EditedPreviewSave, cropped: boolean, picture: string | undefined): LookArt | undefined {
  const size = preview.storedArt?.size;
  return cropped && !preview.file && size && picture !== undefined ? cardArt(picture, preview.imageScale, preview.imagePosition, size, framed) : undefined;
}

/** The art the token shows once saved, as its vellum is made from it: its whole art, else its picture, as each is stored. */
function storedStill(app: App, art: EditedArt, lookArt: LookArt | undefined, editToken: EditTokenInput): Promise<ArtStill> {
  if (art.whole) return Promise.resolve({ still: new Blob([art.whole.bytes]), moving: false });
  if (lookArt) return vaultArtSource(app, lookArt.picture).load();
  if (art.source && art.prepared) {
    // Art kept as it is moves (a video's first frame, an animation's): it casts no shadow.
    return art.kept ? cardArtSource(app, { file: art.source }, 'edited')!.load() : Promise.resolve({ still: art.prepared.image, moving: false });
  }
  return vaultArtSource(app, editToken.imagePath ?? '').load();
}

/**
 * The look an edit saves: what the panel set, with the whole art kept where the picture and its crop stayed as they
 * were, moved where the card moved it, new where a picture was chosen or cut out of its paper, and none where the card
 * had the stored crop alone and changed it (the cropped picture is then what is drawn); its vellum made from the art as it is stored. Everything it needs is written
 * here and named in `written`.
 */
async function editedLook(save: EditedPreviewSave, cropped: boolean, art: EditedArt, vellum: CardVellumSave | null): Promise<TokenLook | undefined> {
  const { app, preview, editToken } = save;
  const { art: _art, ...chosen } = preview.look ?? {};
  const kept = async (path: Promise<string>): Promise<string> => {
    save.written.push(await path);
    return path;
  };
  const stored = editToken.look?.art;
  let lookArt: LookArt | undefined = movedArt(save, cropped, stored?.picture) ?? (cropped || preview.file ? undefined : stored);
  if (art.whole) lookArt = art.whole.art(await kept(writeLookPicture(app, preview.name, art.whole.bytes, storedArtExtension(art.whole.bytes))));
  const look: TokenLook = await save.held.look({ ...chosen, ...(lookArt && { art: lookArt }) });
  const still = vellum ? await storedStill(app, art, lookArt, editToken).catch(() => ({ still: new Blob(), moving: false })) : { still: new Blob(), moving: false };
  return withSavedVellum(app, {
    look: Object.keys(look).length > 0 ? look : undefined, showRing: save.framed, name: preview.name, art: still,
  }, vellum, (name, bytes) => kept(writeLookPicture(app, name, bytes, storedArtExtension(bytes))));
}

/**
 * Updates an edited asset from its preview, writing a new image only when one was
 * uploaded or the crop changed. Returns whether it was saved. The pictures of its
 * look are stored first: where one fails, nothing of the edit is saved and the error reaches the caller.
 */
export async function saveEditedPreview(save: EditedPreviewSave): Promise<boolean> {
  const { app, assetService, thumbnails, editToken, preview, tags, mode } = save;
  const cropped = cropsStoredImage(preview, editToken, save.framed);
  const vellum = mode === 'token' ? await editedVellumPlan(app, preview, save.framed, vellumChanged(preview, editToken, cropped, ringDefaultsOf(app))) : null;
  // A token only opened beside others keeps its record, and the time it was changed.
  if (!save.again && !vellum && !cropped && asOpened(preview, editToken)) return true;
  // One order: the art is read and converted, the look worked out from it as it will be stored, everything written,
  // then the record changed.
  const art = await readEditedArt(save, cropped, vellum?.cutPaper ?? false);
  if (!art) return false;
  const look = mode === 'token' ? await editedLook(save, cropped, art, vellum) : undefined;
  /** Names the edit in the asset's record, with the art that replaced its own; returns the thumbnail it named before. */
  const record = async (replaced?: StoredArt): Promise<string | undefined> => {
    const before = await assetService.getAssetById(editToken.id);
    const beforeToken = before?.type === 'token' ? before : null;
    const fields = editedFields(
      { name: preview.name, size: preview.size, tags: preview.tags ?? tags, look, showRing: preview.showRing ?? true },
      { name: editToken.name, size: editToken.size, tags: editToken.tags, look: editToken.look, showRing: editToken.showRing ?? true },
      before && { name: before.name, size: beforeToken ? beforeToken.size : preview.size, tags: before.tags, look: beforeToken?.look, showRing: beforeToken?.showRing ?? true },
      save.tried, replaced !== undefined,
    );
    const showRing = mode === 'token' ? ringSwitch(fields.look, fields.showRing) : undefined;
    const updates: AssetUpdates = {
      name: fields.name, size: fields.size, tags: fields.tags,
      // Left out where it stays: the file may have been renamed since the card was opened, and the record followed it.
      ...(replaced && { imagePath: replaced.imagePath, thumbnailPath: replaced.thumbnailPath }),
      ...(mode === 'token' && { ...(fields.look !== beforeToken?.look && { look: fields.look }), showRing }),
    };
    save.onTry(updates);
    await assetService.updateAsset(editToken.id, updates);
    save.onChanged();
    if (mode === 'token' && showRing !== undefined) {
      if (save.again || (beforeToken?.showRing !== false) !== showRing) save.ringSwitches.push({ id: editToken.id, showRing });
      if (beforeToken) save.replaced.push(beforeToken);
    }
    return before?.type === 'token' || before?.type === 'map' ? before.thumbnailPath : undefined;
  };
  const { source, prepared } = art;
  if (source && prepared) {
    const stored = { storedPath: editToken.imagePath, name: preview.name, bytes: await prepared.image.arrayBuffer(), keptName: source.name, thumbnail: prepared.thumbnail };
    await save.inTurn(() => replaceStoredArt(app, thumbnails, stored, async (replaced) => {
      if (mode === 'map') prebuildMosaicCanvasAt(app, replaced.imagePath);
      return record(replaced);
    }));
  } else {
    await save.inTurn(() => record());
  }
  return true;
}
