import { TFile, App as ObsidianApp, base64ToArrayBuffer } from 'obsidian';
import type { AssetService, EncounterAsset, EncounterTokenRef } from '../services/AssetService';
import { presentTokenRefs } from '../services/vault-sync/assetFiles';
import { randomHex } from '../utils/randomHex';
import { trashVaultItem } from '../utils/trashVaultItem';
import { generateEncounterThumbnail } from './encounterThumbnail';
import { ENCOUNTER_THUMBNAIL_DIR, encounterThumbnailFile, thumbnailNamedByAnother } from './encounterThumbnailFile';

/** A thumbnail path no file holds: encounters drawn one after another may finish within one millisecond. */
function freeThumbnailPath(app: ObsidianApp): string {
  let path: string;
  do path = `${ENCOUNTER_THUMBNAIL_DIR}/encounter-${Date.now()}-${randomHex(4)}.png`;
  while (app.vault.getAbstractFileByPath(path));
  return path;
}

/** Draws a thumbnail of `tokens` into the encounter thumbnails' folder: its resource URL, '' when none was drawn. */
export async function saveThumbnailToVault(app: ObsidianApp, tokens: readonly EncounterTokenRef[]): Promise<string> {
  const dataUrl = await generateEncounterThumbnail(app, [...tokens]);
  if (!dataUrl) return '';

  try {
    const pngData = base64ToArrayBuffer(dataUrl.slice(dataUrl.indexOf(',') + 1));
    try { await app.vault.createFolder(ENCOUNTER_THUMBNAIL_DIR); } catch { /* exists */ }
    const path = freeThumbnailPath(app);
    await app.vault.createBinary(path, pngData);
    const file = app.vault.getAbstractFileByPath(path);
    if (file instanceof TFile) return app.vault.getResourcePath(file);
  } catch (error) {
    console.error('[encounterSaveService] Error saving thumbnail:', error);
  }
  return '';
}

/** Trashes the thumbnail `previous` showed, now that a new one took its place, unless another encounter still shows it. */
export async function trashReplacedThumbnail(app: ObsidianApp, assetService: AssetService, previous: EncounterAsset): Promise<void> {
  const replaced = encounterThumbnailFile(app, previous.thumbnailUrl);
  if (replaced && !thumbnailNamedByAnother(previous, await assetService.getAssets(undefined, 'encounter'))) await trashVaultItem(app, replaced);
}

/** A thumbnail of the tokens the encounter holds now in place of the one it had, drawn as editing it draws one. */
export async function redrawEncounterThumbnail(app: ObsidianApp, assetService: AssetService, encounterId: string): Promise<void> {
  const current = await assetService.getAssetById(encounterId);
  if (current?.type !== 'encounter') return;
  const thumbnailUrl = await saveThumbnailToVault(app, presentTokenRefs(current));
  if (!thumbnailUrl) return;
  await assetService.updateAsset(encounterId, { thumbnailUrl });
  await trashReplacedThumbnail(app, assetService, current);
}
