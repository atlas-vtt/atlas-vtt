import { App, TFile } from 'obsidian';
import { AssetRegistrationUncertainError } from '../../../../services/assetRegistrationRecovery';
import { withStatblockImportLock } from '../../../../services/statblockImportLock';
import { requireResolvedBestiary, statblockImportCandidate, statblockLookup, type StatblockLookup } from '../../../../services/statblockImportCandidates';
import { AssetService, type NewAsset } from '../../../../services/AssetService';
import { AssetThumbnailService } from '../../../../services/AssetThumbnailService';
import { t } from '../../../../i18n';
import { ArtBatch } from '../../../../services/storedArt';
import { keptArtOf, takesVideo } from './creatorKeptArt';
import { convertWholeArt, type WholeArt } from '../../../../ringPanel/wholeArt';
import { cardArt } from '../../../../ringPanel/cardArt';
import { backgroundPicture, storePluginPicture, takeBack } from '../../../../ringPanel/backgroundPicture';
import { HeldPictureStore } from '../../../../ringPanel/heldPictures';
import { cardVellumSave, withSavedVellum } from '../../../../ringPanel/vellum/savedVellum';
import { isAnimatedImageFile } from '../../../../imageProcessing/animatedImages';
import type { LookArt, TokenLook } from '../../../../tokenLooks/lookTypes';
import { prepareSaveImages, type SaveImageContext } from './prepareSaveImages';
import { saveEditedPreview } from './saveEditedPreview';
import { cardFramed, ringDefaultsOf } from '../../../../ringPanel/cardFrame';
import type { EditTokenInput, TokenPreview } from './types';
import type { UnsettledPreview } from './creatorDraft';
import type { ProcessedImage } from '../../../../imageProcessing/imageProcessing';
import type { SavedToken } from './tokenStatblocks';
import { prebuildMosaicCanvasAt } from '../../../../pixi/mosaicCanvas/prebuildMosaicCanvas';
import { showNotice } from '../../../../ui/notice';
import { primaryPath } from '../../../../services/vault-sync/assetFiles';
import { REFRESH_ASSETS } from '../../../../services/assetEvents';
import { cardSaved } from '../../../../api/apiCardEdits';

export interface SaveTokenPreviewsOptions extends SaveImageContext {
  app: App;
  assetService: AssetService;
  previews: TokenPreview[];
  collection: string;
  tags: string[];
  editToken?: EditTokenInput | null;
  /** New tokens become player characters; an edited token keeps what it is. */
  playerCharacters?: boolean;
  /** Called with every batch of previews once their assets are registered. */
  onSaved?: (ids: string[]) => void;
  /** Called with the tokens of every batch once they are registered (the Statblocks row makes their notes). */
  onTokensSaved?: (tokens: SavedToken[]) => void;
  /** Called with the previews of a batch whose save may or may not have registered them, before that error reaches the caller. */
  onUnsettled?: (previews: UnsettledPreview[]) => void;
  /** Called once per preview as it is saved or fails, with the count so far and the number being saved. */
  onProgress?: (done: number, total: number) => void;
  signal?: AbortSignal;
}

/** A preview whose files are written, waiting for its batch to be registered. */
interface WrittenPreview {
  id: string;
  asset: NewAsset;
  art: string;
}

/** Starts converting each still token's whole art (`look.art`), beside its cropped picture; kept art (a video, an animation) is whole already. */
function prepareWholeArts(previews: readonly TokenPreview[], signal: AbortSignal, cutOut: (preview: TokenPreview) => Promise<boolean>): Map<string, Promise<WholeArt | null>> {
  const prepared = new Map<string, Promise<WholeArt | null>>();
  for (const preview of previews) {
    const file = preview.file;
    if (!file) continue;
    const whole = keptArtOf('token', file).then(async (kept) => (kept ? null : convertWholeArt(file, signal, await cutOut(preview))));
    // A token is saved without its whole art where that fails: it shows as Atlas always drew it.
    prepared.set(preview.id, whole.catch(() => null));
  }
  return prepared;
}

/** The look a new token is saved with: what the ring panel set, and its whole art where it was kept. */
function newTokenLook(preview: TokenPreview, art: LookArt | null): TokenLook | undefined {
  const look: TokenLook = { ...preview.look, ...(art && { art }) };
  return Object.keys(look).length > 0 ? look : undefined;
}

/** Throws when a queued statblock note no longer resolves to an importable creature. */
async function checkStatblock(app: App, preview: TokenPreview, lookup: StatblockLookup | null): Promise<void> {
  if (!preview.statblockPath || !lookup) return;
  const note = app.vault.getAbstractFileByPath(preview.statblockPath);
  if (!(note instanceof TFile)) throw new Error('The statblock note no longer exists.');
  const candidate = await statblockImportCandidate(app, note, lookup);
  if (!candidate || candidate.status !== 'ready') throw new Error(candidate?.detail ?? 'The statblock no longer resolves.');
}

/**
 * Persists every preview as an asset. In edit mode the single preview updates
 * the existing asset and replaces its image when one was uploaded or the crop changed.
 * Returns the number of previews that were saved.
 */
export async function saveTokenPreviews(options: SaveTokenPreviewsOptions): Promise<number> {
  return options.previews.some(p => p.statblockPath)
    ? withStatblockImportLock(options.app, () => savePreviews(options))
    : savePreviews(options);
}

async function savePreviews(options: SaveTokenPreviewsOptions): Promise<number> {
  const { app, assetService, mode, previews, collection, tags, editToken } = options;
  const destinations = await assetService.getCollections();
  const destination = destinations.find(c => c.id === collection) ?? destinations.find(c => c.name === collection);
  if (!destination) throw new Error('The destination collection no longer exists. Choose another collection.');
  const thumbnails = AssetThumbnailService.getInstance(app, assetService);
  const defaults = ringDefaultsOf(app);
  const framed = (preview: TokenPreview): boolean => mode === 'token' && cardFramed(preview, defaults);
  const hasStatblocks = previews.some(p => p.statblockPath);
  if (hasStatblocks) await assetService.refreshMetadata();

  if (editToken) {
    const preview = previews[0];
    if (!preview) return 0;
    return saveEditedPreview({ ...options, thumbnails, editToken, preview, collectionId: destination.id, framed: framed(preview) });
  }

  // Built once: every preview of this save links a different note, so the tokens it adds never change another's check.
  const lookup = hasStatblocks
    ? statblockLookup(await assetService.getTokenAssets(), requireResolvedBestiary(), { collection: destination.id, collections: destinations })
    : null;
  const conversion = new AbortController();
  const stopConversion = (): void => conversion.abort();
  options.signal?.addEventListener('abort', stopConversion, { once: true });
  const vellums = new Map(mode === 'token' ? previews.map((preview) => [preview.id, cardVellumSave(app, preview, framed(preview))] as const) : []);
  const cutOut = async (preview: TokenPreview): Promise<boolean> => (await vellums.get(preview.id))?.cutPaper ?? false;
  const prepared = prepareSaveImages(previews, framed, options, conversion.signal, cutOut);
  const wholeArts = mode === 'token' ? prepareWholeArts(previews, conversion.signal, cutOut) : new Map<string, Promise<WholeArt | null>>();
  let saved = 0;
  let done = 0;

  const batch = new ArtBatch<WrittenPreview>(app, thumbnails);
  /** The files written for the preview being written, taken back where it fails before it joins the batch. */
  let writing: string[] = [];
  let storedHeld = false;
  const written = (stored: { imagePath: string; thumbnailPath?: string }): string => {
    writing.push(stored.imagePath, ...(stored.thumbnailPath ? [stored.thumbnailPath] : []));
    return stored.imagePath;
  };
  // Pictures the ring panel or a plugin held are stored once, in the batch of the first token that names them.
  const heldPictures = (): HeldPictureStore => new HeldPictureStore({
    background: async (file) => {
      storedHeld = true;
      return written(await batch.write({ ...await backgroundPicture(file), forLook: true }));
    },
    asItIs: async (file, name) => {
      storedHeld = true;
      const path = await storePluginPicture(app, file, name);
      batch.hold(path);
      return written({ imagePath: path });
    },
  });
  let held = heldPictures();
  const register = async (): Promise<void> => {
    const written = batch.pending;
    if (written.length === 0) return;
    try {
      const added = await batch.register((previews) => assetService.addAssets(previews.map(w => w.asset)));
      // A plugin's edits of these cards learn the token each became (`TokenEdit.saved`).
      written.forEach(({ id }, index) => { if (added[index]) cardSaved(id, added[index].id); });
    } catch (error) {
      if (error instanceof AssetRegistrationUncertainError) {
        options.onUnsettled?.(written.map(({ id, art }) => {
          const record = error.records.find(tried => primaryPath(tried) === art);
          return { id, art, ...(record && { record }) };
        }));
        throw error;
      }
      showNotice(t(`creator.${mode}.saveFailedCount`, { count: written.length, error: error instanceof Error ? error.message : t('creator.indexWriteFailed') }));
      // The batch took back what it stored of them: a later token stores it again.
      held = heldPictures();
      return;
    }
    saved += written.length;
    for (const { asset } of written) {
      if (asset.type === 'map') prebuildMosaicCanvasAt(app, asset.mapFilePath);
    }
    options.onSaved?.(written.map(w => w.id));
    options.onTokensSaved?.(written.flatMap(({ asset }) => (asset.type === 'token' ? [{ name: asset.name, imagePath: asset.imagePath, statblockPath: asset.statblockPath }] : [])));
  };

  /** Writes a preview's files into the batch; a failure is reported and leaves nothing behind. */
  const write = async (preview: TokenPreview, pending: Promise<ProcessedImage>): Promise<void> => {
    const video = preview.file !== null && takesVideo(mode, preview.file.name) ? preview.file : null;
    writing = [];
    storedHeld = false;
    try {
      await checkStatblock(app, preview, lookup);
      const { image, thumbnail } = await pending;
      if (options.signal?.aborted) return;
      const stored = await batch.write({
        name: preview.name, bytes: await image.arrayBuffer(),
        ...(video && { keptName: video.name }),
        // A video without one is left to the background pass: reading it again now would only wait.
        ...((thumbnail || !video) && { thumbnail }),
      });
      const { imagePath, thumbnailPath } = stored;
      written(stored);
      const whole = await wholeArts.get(preview.id);
      const wholePath = whole && !options.signal?.aborted ? written(await batch.write({ name: preview.name, bytes: whole.bytes, forLook: true })) : null;
      const chosenLook = mode === 'token' ? await held.look(newTokenLook(preview, whole && wholePath ? cardArt(wholePath, preview.imageScale, preview.imagePosition, whole, framed(preview)) : null), preview.name) : undefined;
      const look = mode === 'token' ? await withSavedVellum(app, {
        look: chosenLook, showRing: framed(preview), name: preview.name,
        art: whole ? { still: new Blob([whole.bytes]), moving: false } : { still: thumbnail ?? image, moving: video !== null || await isAnimatedImageFile(image).catch(() => false) },
      }, await vellums.get(preview.id) ?? null, async (name, bytes) => written(await batch.write({ name, bytes, forLook: true }))) : undefined;
      const metadata = { collection: destination.id, tags: preview.tags ?? tags, ...(thumbnailPath && { thumbnailPath }) };
      const asset: NewAsset = mode === 'map'
        ? { type: 'map', name: preview.name, mapFilePath: imagePath, ...metadata }
        : {
          type: 'token', showRing: framed(preview), name: preview.name, imagePath, ...(look && { look }),
          ...(preview.size !== undefined && { size: preview.size }),
          ...(preview.statblockPath ? { statblockPath: preview.statblockPath } : {}),
          ...(options.playerCharacters && { playerCharacter: true as const }), ...metadata,
        };
      batch.add({ id: preview.id, asset, art: imagePath });
    } catch (error) {
      // What was written for it belongs to nothing; pictures stored for it are stored again by a later token that names them.
      await takeBack(app, writing);
      if (storedHeld) held = heldPictures();
      showNotice(`${preview.name}: ${error instanceof Error ? error.message : t('creator.saveFailed')}`);
    } finally {
      if (!options.signal?.aborted) options.onProgress?.(++done, prepared.size);
    }
  };

  options.onProgress?.(done, prepared.size);
  try {
    for (const preview of previews) {
      if (options.signal?.aborted) break;
      const pending = prepared.get(preview.id);
      if (!pending) continue;
      await write(preview, pending);
      if (batch.full) await register();
    }
    await register();
  } finally {
    options.signal?.removeEventListener('abort', stopConversion);
    conversion.abort();
    if (saved) app.workspace.trigger(REFRESH_ASSETS);
  }
  return saved;
}
