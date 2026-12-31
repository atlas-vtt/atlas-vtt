import { App, TFile } from 'obsidian';
import { AssetRegistrationUncertainError } from '../../../../services/assetRegistrationRecovery';
import { withStatblockImportLock } from '../../../../services/statblockImportLock';
import { requireResolvedBestiary, statblockImportCandidate, statblockLookup, type StatblockLookup } from '../../../../services/statblockImportCandidates';
import { AssetService, type Asset, type NewAsset } from '../../../../services/AssetService';
import { AssetThumbnailService } from '../../../../services/AssetThumbnailService';
import { registeredTagNames } from '../../../../services/registeredTags';
import { t } from '../../../../i18n';
import { ArtBatch, REGISTER_BATCH } from '../../../../services/storedArt';
import { keptArtOf, takesVideo } from './creatorKeptArt';
import { convertWholeArt, type WholeArt } from '../../../../ringPanel/wholeArt';
import { cardArt } from '../../../../ringPanel/cardArt';
import { takeBack } from '../../../../ringPanel/backgroundPicture';
import { whileHeld } from '../../../../ringPanel/heldPictures';
import { picturesOfLooks } from '../../../../tokenLooks/lookPictures';
import { HeldBatchPictures } from './heldBatchPictures';
import { cardVellumSave, paintSavedVellum, withoutLookBackground, writePaintedVellum, type PaintedSavedVellum } from '../../../../ringPanel/vellum/savedVellum';
import { isAnimatedImageFile } from '../../../../imageProcessing/animatedImages';
import type { LookArt, LookBackground, TokenLook } from '../../../../tokenLooks/lookTypes';
import { vellumWaits } from '../../../../tokenLooks/lookVellum';
import { prepareSaveImage, type SaveImageContext } from './prepareSaveImages';
import { SAVE_BYTES, SAVE_CONCURRENCY } from './saveLimits';
import { saveEditedPreviews } from './saveEditedPreviews';
import { cardFramed, ringDefaultsOf } from '../../../../ringPanel/cardFrame';
import type { CreatedCard, EditTokenInput, TokenPreview } from './types';
import type { UnsettledPreview } from './creatorDraft';
import type { PreparedSaveLookup } from './preparedSave';
import type { SavedToken } from './tokenStatblocks';
import { prebuildMosaicCanvasAt } from '../../../../pixi/mosaicCanvas/prebuildMosaicCanvas';
import { showNotice } from '../../../../ui/notice';
import { ByteGate } from '../../../../utils/byteGate';
import { inPool } from '../../../../utils/inPool';
import { primaryPath } from '../../../../services/vault-sync/assetFiles';
import { REFRESH_ASSETS } from '../../../../services/assetEvents';

export interface SaveTokenPreviewsOptions extends SaveImageContext {
  app: App;
  assetService: AssetService;
  previews: TokenPreview[];
  collection: string;
  /** Edited assets stay each in the collection it is in, whatever `collection` says. */
  staysInCollection?: boolean;
  tags: string[];
  /** The assets edited, each by the preview with its id; left out, every preview becomes a new asset. */
  editTokens?: readonly EditTokenInput[] | null;
  /** New tokens become player characters; an edited token keeps what it is. */
  playerCharacters?: boolean;
  /**
   * The cards come from a plugin, which hears of the tokens made of them. A note they link may still be to come, and
   * their tags new to the collection.
   */
  onCreated?: ((created: readonly CreatedCard[]) => void) | undefined;
  /** Pre-computed artifacts (whole art, settled crops, stored vellum) ready to reuse when still current. */
  preparedSave?: PreparedSaveLookup | undefined;
  /** Called with every batch of previews once their assets are registered. */
  onSaved?: (ids: string[]) => void;
  /** Called with the tokens of every batch once they are registered (the Statblocks row makes their notes). */
  onTokensSaved?: (tokens: SavedToken[]) => void;
  /** Called with the library ids of the maps of every batch once they are registered. */
  onMapsSaved?: (ids: string[]) => void;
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
 * Persists every preview as an asset. In edit mode each preview updates its
 * existing asset instead (`saveEditedPreviews`).
 * Returns the number of previews that were saved.
 */
export async function saveTokenPreviews(options: SaveTokenPreviewsOptions): Promise<number> {
  // Edited cards leave no draft that would hold their pictures once their creator closes.
  if (options.editTokens) return whileHeld(() => picturesOfLooks(options.previews), () => savePreviews(options));
  return checksStatblocks(options)
    ? withStatblockImportLock(options.app, () => savePreviews(options))
    : savePreviews(options);
}

const checksStatblocks = ({ previews, onCreated }: SaveTokenPreviewsOptions): boolean => !onCreated && previews.some(p => p.statblockPath);

async function savePreviews(options: SaveTokenPreviewsOptions): Promise<number> {
  const { app, assetService, mode, previews, collection, tags, editTokens } = options;
  const destinations = await assetService.getCollections();
  const destination = destinations.find(c => c.id === collection) ?? destinations.find(c => c.name === collection);
  if (!destination) throw new Error('The destination collection no longer exists. Choose another collection.');
  const thumbnails = AssetThumbnailService.getInstance(app, assetService);
  const defaults = ringDefaultsOf(app);
  const framed = (preview: TokenPreview): boolean => mode === 'token' && cardFramed(preview, defaults);
  const hasStatblocks = checksStatblocks(options);
  if (hasStatblocks) await assetService.refreshMetadata();

  if (editTokens) return saveEditedPreviews({ ...options, thumbnails, editTokens, collectionId: options.staysInCollection ? null : destination.id, framed });

  // Built once: every preview of this save links a different note, so the tokens it adds never change another's check.
  const lookup = hasStatblocks
    ? statblockLookup(await assetService.getTokenAssets(), requireResolvedBestiary(), { collection: destination.id, collections: destinations })
    : null;
  const tagNames = options.onCreated && !options.signal?.aborted ? await registeredTagNames(assetService, destination.id, 'tokens', previews.flatMap(p => p.tags ?? tags)) : null;
  const tagsOf = (preview: TokenPreview): string[] => {
    const own = preview.tags ?? tags;
    return tagNames ? [...new Set(own.flatMap(tag => tagNames.get(tag) ?? []))] : own;
  };
  const conversion = new AbortController();
  const stopConversion = (): void => conversion.abort();
  options.signal?.addEventListener('abort', stopConversion, { once: true });

  const saveable = previews.filter((preview): preview is TokenPreview & { file: File } => preview.file !== null);
  const total = saveable.length;
  let saved = 0;
  let done = 0;

  const batch = new ArtBatch<WrittenPreview>(app, thumbnails);
  const held = new HeldBatchPictures<WrittenPreview>(app, batch);

  const register = async (): Promise<void> => {
    const written = batch.pending;
    if (written.length === 0) return;
    let assets: readonly Asset[];
    try {
      assets = await batch.register((items) => assetService.addAssets(items.map(w => w.asset)));
    } catch (error) {
      if (error instanceof AssetRegistrationUncertainError) {
        options.onUnsettled?.(written.map(({ id, art }) => {
          const record = error.records.find(tried => primaryPath(tried) === art);
          return { id, art, ...(record && { record }) };
        }));
        throw error;
      }
      showNotice(t(`creator.${mode}.saveFailedCount`, { count: written.length, error: error instanceof Error ? error.message : t('creator.indexWriteFailed') }));
      // The batch took back what it stored of them: a later chunk stores held pictures again.
      held.reset();
      return;
    }
    saved += written.length;
    for (const { asset } of written) {
      if (asset.type === 'map') prebuildMosaicCanvasAt(app, asset.mapFilePath);
    }
    options.onSaved?.(written.map(w => w.id));
    options.onMapsSaved?.(assets.flatMap(({ id, type }) => (type === 'map' ? [id] : [])));
    options.onCreated?.(written.flatMap(({ id }, at) => { const token = assets[at]; return token?.type === 'token' ? [{ id, token }] : []; }));
    options.onTokensSaved?.(written.flatMap(({ asset }) => (asset.type === 'token' ? [{ name: asset.name, imagePath: asset.imagePath, statblockPath: asset.statblockPath }] : [])));
  };

  /** Converts, paints and writes one preview's files in parallel; a failure or abort leaves nothing behind for it. */
  const prepareAndWrite = async (preview: TokenPreview & { file: File }): Promise<WrittenPreview | null> => {
    const { file } = preview;
    const video = takesVideo(mode, file.name) ? file : null;
    const ownWritten: string[] = [];
    const recordOwn = (stored: { imagePath: string; thumbnailPath?: string }): string => {
      ownWritten.push(stored.imagePath, ...(stored.thumbnailPath ? [stored.thumbnailPath] : []));
      return stored.imagePath;
    };
    const cleanup = async (): Promise<void> => {
      await takeBack(app, ownWritten);
      batch.release(ownWritten);
      await held.release(preview.id);
    };
    try {
      await checkStatblock(app, preview, lookup);
      if (options.signal?.aborted) return null;
      const isFramed = framed(preview);
      const vellumPlan = mode === 'token' ? await cardVellumSave(app, preview, isFramed) : null;
      const cutOut = vellumPlan?.cutPaper ?? false;
      const pre = options.preparedSave?.takeForSave(preview, isFramed, cutOut, defaults, conversion.signal) ?? {};

      const imagePromise = pre.crop
        ? pre.crop
        : prepareSaveImage(file, preview, isFramed, options, conversion.signal, cutOut).then((processed) => ({
          processed, imageBytes: null as ArrayBuffer | null, thumbnailBytes: null as ArrayBuffer | null,
        }));
      const wholePromise: Promise<WholeArt | null> = mode === 'token'
        ? (pre.whole ?? keptArtOf('token', file).then((kept) => (kept ? null : convertWholeArt(file, conversion.signal, cutOut)))).catch(() => null)
        : Promise.resolve(null);
      const [{ processed: { image, thumbnail }, imageBytes, thumbnailBytes }, whole] = await Promise.all([imagePromise, wholePromise]);
      if (options.signal?.aborted) return null;

      // Paint stored vellum (or reuse the pre-painted one) while art and whole art write to disk.
      const vellumPaint: Promise<PaintedSavedVellum | null> = mode === 'token' && vellumPlan
        ? (pre.vellum ?? (async () => {
          const previewLook = newTokenLook(preview, whole ? cardArt('saving', preview.imageScale, preview.imagePosition, whole, isFramed) : null);
          const art = whole
            ? { still: new Blob([whole.bytes]), moving: false }
            : { still: thumbnail ?? image, moving: video !== null || await isAnimatedImageFile(image).catch(() => false) };
          return paintSavedVellum(defaults, { look: previewLook, showRing: isFramed, name: preview.name, art }, vellumPlan, {
            signal: conversion.signal,
          });
        })()).catch((error: unknown) => {
          if (!conversion.signal.aborted) console.warn(`[Vellum] ${preview.name} is saved without its vellum:`, error);
          return null;
        })
        : Promise.resolve(null);

      const artBytesPromise = imageBytes ? Promise.resolve(imageBytes) : image.arrayBuffer();
      const thumbData = thumbnailBytes ?? thumbnail;
      const artWrite = artBytesPromise.then((bytes) => batch.write({
        name: preview.name, bytes, ...(video && { keptName: video.name }),
        // A video without one is left to the background pass: reading it again now would only wait.
        ...((thumbData || !video) && { thumbnail: thumbData }),
      })).then((stored) => { recordOwn(stored); return stored; });
      const wholeWrite = whole ? batch.write({ name: preview.name, bytes: whole.bytes, forLook: true }).then((stored) => recordOwn(stored)) : Promise.resolve(null);
      const vellumWrite: Promise<LookBackground | null> = vellumPaint.then((painted) => (
        painted && !options.signal?.aborted
          ? writePaintedVellum(preview.name, painted, async (name, bytes) => recordOwn(await batch.write({ name, bytes, forLook: true })))
          : null
      ));

      // Settle every sibling write before cleanup so no write finishes after `takeBack`.
      const [artResult, wholeResult, vellumResult] = await Promise.allSettled([artWrite, wholeWrite, vellumWrite]);
      if (artResult.status === 'rejected') throw artResult.reason;
      if (wholeResult.status === 'rejected') throw wholeResult.reason;
      const vellumBackground = vellumResult.status === 'fulfilled' ? vellumResult.value : (console.warn(`[Vellum] ${preview.name} is saved without its vellum:`, vellumResult.reason), null);
      if (options.signal?.aborted) {
        await cleanup();
        return null;
      }

      const { imagePath, thumbnailPath } = artResult.value;
      const wholePath = wholeResult.value;
      const chosenLook = mode === 'token'
        ? await held.resolve(preview.id, newTokenLook(preview, whole && wholePath ? cardArt(wholePath, preview.imageScale, preview.imagePosition, whole, isFramed) : null))
        : undefined;
      if (options.signal?.aborted) {
        await cleanup();
        return null;
      }
      const look = mode === 'token'
        ? (vellumPlan
          ? (() => { const rest = withoutLookBackground(chosenLook); return vellumBackground ? { ...rest, background: vellumBackground } : rest; })()
          : (vellumWaits(chosenLook?.background) ? withoutLookBackground(chosenLook) : chosenLook))
        : undefined;
      const metadata = { collection: destination.id, tags: tagsOf(preview), ...(thumbnailPath && { thumbnailPath }) };
      const asset: NewAsset = mode === 'map'
        ? { type: 'map', name: preview.name, mapFilePath: imagePath, ...metadata }
        : {
          type: 'token', showRing: isFramed, name: preview.name, imagePath, ...(look && { look }),
          ...(preview.size !== undefined && { size: preview.size }),
          ...(preview.statblockPath ? { statblockPath: preview.statblockPath } : {}),
          ...(preview.key !== undefined && { key: preview.key }),
          ...((options.playerCharacters || preview.playerCharacter) && { playerCharacter: true as const }), ...metadata,
        };
      return { id: preview.id, asset, art: imagePath };
    } catch (error) {
      await cleanup();
      if (!options.signal?.aborted) {
        showNotice(`${preview.name}: ${error instanceof Error ? error.message : t('creator.saveFailed')}`);
      }
      return null;
    } finally {
      if (!options.signal?.aborted) options.onProgress?.(++done, total);
    }
  };

  const gate = new ByteGate(SAVE_BYTES);
  options.onProgress?.(done, total);
  try {
    for (let offset = 0; offset < saveable.length; offset += REGISTER_BATCH) {
      if (options.signal?.aborted) break;
      const chunk = saveable.slice(offset, offset + REGISTER_BATCH);
      // Uploads can be videos of hundreds of megabytes, whose bytes a write holds: those take turns.
      const results = await inPool(chunk, SAVE_CONCURRENCY, (preview) => gate.hold(preview.file.size, () => (options.signal?.aborted ? Promise.resolve(null) : prepareAndWrite(preview))));
      for (const written of results) if (written) batch.add(written);
      await register();
    }
  } finally {
    options.signal?.removeEventListener('abort', stopConversion);
    conversion.abort();
    if (saved) app.workspace.trigger(REFRESH_ASSETS);
  }
  return saved;
}
