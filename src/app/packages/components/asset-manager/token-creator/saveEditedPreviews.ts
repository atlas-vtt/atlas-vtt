import type { TokenAsset } from '../../../../services/AssetService';
import { REFRESH_ASSETS } from '../../../../services/assetEvents';
import { syncPlacedRingSwitches, type TokenRingSwitch } from '../../../../services/tokenRingSync';
import { trashLookPicturesOf } from '../../../../services/tokenLooks/replacedLookPictures';
import { transferAssets } from '../../../../services/assetTransfer/assetTransfer';
import { storeBackgroundPicture, takeBack } from '../../../../ringPanel/backgroundPicture';
import { HeldPictureStore } from '../../../../ringPanel/heldPictures';
import { lookPictures, picturesOfLooks } from '../../../../tokenLooks/lookPictures';
import { showNotice } from '../../../../ui/notice';
import { t } from '../../../../i18n';
import { ByteGate } from '../../../../utils/byteGate';
import { inPool } from '../../../../utils/inPool';
import { SerialLock } from '../../../../utils/serialLock';
import { SAVE_BYTES, SAVE_CONCURRENCY } from './saveLimits';
import { saveEditedPreview, type EditedPreviewSave } from './saveEditedPreview';
import type { TriedRecord } from './editedOverRecord';
import type { EditTokenInput, TokenPreview } from './types';

export interface EditedPreviewsSave extends Omit<EditedPreviewSave, 'editToken' | 'preview' | 'framed' | 'held' | 'inTurn' | 'written' | 'replaced' | 'ringSwitches' | 'onChanged' | 'again' | 'tried' | 'onTry'> {
  editTokens: readonly EditTokenInput[];
  previews: readonly TokenPreview[];
  /** The collection the edited assets belong to afterwards; null leaves each in its own. */
  collectionId: string | null;
  framed: (preview: TokenPreview) => boolean;
  /** Called with the previews that were saved where others were not, so only those stay to be tried again. */
  onSaved?: ((ids: string[]) => void) | undefined;
  onProgress?: ((done: number, total: number) => void) | undefined;
}

/** Tokens whose last save failed, until one succeeds (`EditedPreviewSave.again`), with what a failed try gave the record. */
const failed = new WeakMap<EditTokenInput, TriedRecord | undefined>();

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : t('creator.saveFailed'));

/**
 * Updates every edited asset from its preview and returns how many were saved. Their pictures are made side by side,
 * the records changed one after another. One that fails keeps none of the others back; its reason is told in a notice,
 * or reaches the caller where it is the only one.
 */
export async function saveEditedPreviews(options: EditedPreviewsSave): Promise<number> {
  const { previews } = options;
  const { saved, failures, written, replaced, ringSwitches, changed } = await storeEdits(options);
  if (ringSwitches.length > 0) await syncPlacedRingSwitches(options.app, options.assetService, ringSwitches);
  await settlePictures(options, written, replaced, previews.filter((preview) => !saved.includes(preview)));
  if (failures[0] && previews.length === 1) throw failures[0].error;
  for (const { preview, error } of failures) {
    console.error(`[TokenCreator] Failed to save ${preview.name}:`, error);
    showNotice(`${preview.name}: ${messageOf(error)}`);
  }
  const moved = await moveToCollection(options, saved);
  // `transferAssets` already triggers `REFRESH_ASSETS` when any asset moved; skip it altogether on a no-op save.
  if (changed && !moved) options.app.workspace.trigger(REFRESH_ASSETS);
  if (saved.length < previews.length) options.onSaved?.(saved.map((preview) => preview.id));
  return saved.length;
}

interface StoredEdits extends Pick<EditedPreviewSave, 'written' | 'replaced' | 'ringSwitches'> {
  saved: TokenPreview[];
  failures: { preview: TokenPreview; error: unknown }[];
  changed: boolean;
}

/** Stores every edit, `SAVE_CONCURRENCY` side by side but for their records. */
async function storeEdits({ editTokens, previews, collectionId: _, framed, onProgress, ...save }: EditedPreviewsSave): Promise<StoredEdits> {
  const { app } = save;
  const byId = new Map(editTokens.map((token) => [token.id, token]));
  const written: string[] = [];
  const replaced: TokenAsset[] = [];
  const ringSwitches: TokenRingSwitch[] = [];
  const failures: StoredEdits['failures'] = [];
  let changed = false;
  const onChanged = (): void => { changed = true; };
  // One store for all: a background given to many tokens is one file.
  const held = new HeldPictureStore(async (file) => {
    const path = await storeBackgroundPicture(app, file);
    written.push(path);
    return path;
  });
  const records = new SerialLock();
  const gate = new ByteGate(SAVE_BYTES);
  let done = 0;
  onProgress?.(done, previews.length);
  const results = await inPool(previews, SAVE_CONCURRENCY, async (preview) => {
    const editToken = byId.get(preview.id);
    if (!editToken) return false;
    let tried = failed.get(editToken);
    try {
      const stored = await gate.hold(preview.file?.size ?? 0, () => saveEditedPreview({
        ...save, editToken, preview, framed: framed(preview), again: failed.has(editToken), tried, held, written, replaced, ringSwitches, onChanged, inTurn: (task) => records.run(task),
        onTry: (updates) => { tried = updates; },
      }));
      if (stored) failed.delete(editToken);
      return stored;
    } catch (error) {
      failed.set(editToken, tried);
      failures.push({ preview, error });
      return false;
    } finally {
      onProgress?.(++done, previews.length);
    }
  });
  return { saved: previews.filter((_, index) => results[index]), failures, written, replaced, ringSwitches, changed };
}

/**
 * Trashes the look pictures no record names now: written for a record that failed, or given up by an edit. Only once
 * every record is stored, since one token can take a picture another gives up; what a token not saved names stays, on its card and in its file.
 */
async function settlePictures({ app, assetService, previews, editTokens }: EditedPreviewsSave, written: readonly string[], replaced: readonly TokenAsset[], unsaved: readonly TokenPreview[]): Promise<void> {
  if (written.length > 0) {
    const stored = await Promise.all(previews.map((preview) => assetService.getAssetById(preview.id)));
    const named = new Set(stored.flatMap((asset) => (asset?.type === 'token' ? lookPictures(asset.look) : [])));
    await takeBack(app, written.filter((path) => !named.has(path)));
  }
  const ids = new Set(unsaved.map((preview) => preview.id));
  await trashLookPicturesOf(app, assetService, replaced, picturesOfLooks([...unsaved, ...editTokens.filter((token) => ids.has(token.id))]));
}

/** Moves the saved assets to the collection chosen, together, since a move reads every scene. Their edits are stored by then, so a move that fails is told and undoes none. */
async function moveToCollection({ app, assetService, collectionId }: EditedPreviewsSave, saved: readonly TokenPreview[]): Promise<boolean> {
  if (collectionId === null) return false;
  const stored = await Promise.all(saved.map((preview) => assetService.getAssetById(preview.id)));
  const assetIds = stored.flatMap((asset) => (asset && asset.collection !== collectionId ? [asset.id] : []));
  if (assetIds.length === 0) return false;
  try {
    await transferAssets(app, assetService, { assetIds, targetCollectionId: collectionId, mode: 'move' });
    return true;
  } catch (error) {
    console.error(`[TokenCreator] Could not move edited assets to ${collectionId}:`, error);
    const what = saved.length === 1 ? t('common.quoted', { name: saved[0]!.name }) : t('transfer.selection');
    showNotice(t('transfer.moveFailed', { what, error: messageOf(error) }));
    return false;
  }
}
