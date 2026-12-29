import { transferAssets } from '../../../../services/assetTransfer/assetTransfer';
import { storeBackgroundPicture, takeBack } from '../../../../ringPanel/backgroundPicture';
import { HeldPictureStore } from '../../../../ringPanel/heldPictures';
import { lookPictures } from '../../../../tokenLooks/lookPictures';
import { showNotice } from '../../../../ui/notice';
import { t } from '../../../../i18n';
import { ByteGate } from '../../../../utils/byteGate';
import { inPool } from '../../../../utils/inPool';
import { SerialLock } from '../../../../utils/serialLock';
import { SAVE_BYTES, SAVE_CONCURRENCY } from './saveLimits';
import { saveEditedPreview, type EditedPreviewSave } from './saveEditedPreview';
import type { EditTokenInput, TokenPreview } from './types';

export interface EditedPreviewsSave extends Omit<EditedPreviewSave, 'editToken' | 'preview' | 'framed' | 'held' | 'inTurn'> {
  editTokens: readonly EditTokenInput[];
  previews: readonly TokenPreview[];
  /** The collection the edited assets belong to afterwards. */
  collectionId: string;
  framed: (preview: TokenPreview) => boolean;
  /** Called with the previews that were saved where others were not, so only those stay to be tried again. */
  onSaved?: ((ids: string[]) => void) | undefined;
  onProgress?: ((done: number, total: number) => void) | undefined;
}

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : t('creator.saveFailed'));

/**
 * Updates every edited asset from its preview and returns how many were saved. Their pictures are made side by side,
 * the records changed one after another: tokens can share a picture, which an edit trashes only once no record names it.
 * One that fails keeps none of the others back; its reason is told in a notice, or reaches the caller where it is the only one.
 */
export async function saveEditedPreviews({ editTokens, previews, collectionId, framed, onSaved, onProgress, ...save }: EditedPreviewsSave): Promise<number> {
  const { app, assetService } = save;
  const byId = new Map(editTokens.map((token) => [token.id, token]));
  const heldPaths: string[] = [];
  const held = new HeldPictureStore(async (file) => {
    const path = await storeBackgroundPicture(app, file);
    heldPaths.push(path);
    return path;
  });
  const records = new SerialLock();
  const gate = new ByteGate(SAVE_BYTES);
  const failures: { preview: TokenPreview; error: unknown }[] = [];
  let done = 0;
  onProgress?.(done, previews.length);
  const results = await inPool(previews, SAVE_CONCURRENCY, async (preview) => {
    const editToken = byId.get(preview.id);
    try {
      return editToken !== undefined && await gate.hold(preview.file?.size ?? 0, () => saveEditedPreview({
        ...save, editToken, preview, framed: framed(preview), held, inTurn: (task) => records.run(task),
      }));
    } catch (error) {
      failures.push({ preview, error });
      return false;
    } finally {
      onProgress?.(++done, previews.length);
    }
  });
  const saved = previews.filter((_, index) => results[index]);
  if (heldPaths.length > 0) {
    const stored = await Promise.all(previews.map((preview) => assetService.getAssetById(preview.id)));
    const named = new Set(stored.flatMap((asset) => (asset?.type === 'token' ? lookPictures(asset.look) : [])));
    await takeBack(app, heldPaths.filter((path) => !named.has(path)));
  }
  if (failures[0] && previews.length === 1) throw failures[0].error;
  for (const { preview, error } of failures) {
    console.error(`[TokenCreator] Failed to save ${preview.name}:`, error);
    showNotice(`${preview.name}: ${messageOf(error)}`);
  }
  await moveToCollection(save, saved, collectionId);
  if (saved.length < previews.length) onSaved?.(saved.map((preview) => preview.id));
  return saved.length;
}

/** Moves the saved assets to the collection chosen, together, since a move reads every scene. Their edits are stored by then, so a move that fails is told and undoes none. */
async function moveToCollection({ app, assetService }: Pick<EditedPreviewSave, 'app' | 'assetService'>, saved: readonly TokenPreview[], collectionId: string): Promise<void> {
  const stored = await Promise.all(saved.map((preview) => assetService.getAssetById(preview.id)));
  const assetIds = stored.flatMap((asset) => (asset && asset.collection !== collectionId ? [asset.id] : []));
  if (assetIds.length === 0) return;
  try {
    await transferAssets(app, assetService, { assetIds, targetCollectionId: collectionId, mode: 'move' });
  } catch (error) {
    console.error(`[TokenCreator] Could not move edited assets to ${collectionId}:`, error);
    const what = saved.length === 1 ? t('common.quoted', { name: saved[0]!.name }) : t('transfer.selection');
    showNotice(t('transfer.moveFailed', { what, error: messageOf(error) }));
  }
}
