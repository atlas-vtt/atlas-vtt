import { TFile, type App } from 'obsidian';
import { lookPictures } from '../../tokenLooks/lookPictures';
import type { TokenLook } from '../../tokenLooks/lookTypes';
import { trashVaultItems } from '../../utils/trashVaultItem';
import type { AssetService, TokenAsset } from '../AssetService';
import { tokenArtwork } from '../assetBelongings';
import { ATLAS_VTT_DIR } from '../assetPaths';
import { lookPicturesInUse } from './lookPicturesInUse';

/**
 * Trashes the pictures a library token's look named before an edit (`before`) and names no more (`after`), where
 * nothing still shows them: Atlas's own only, as a delete does (`trashedOnDelete`), and none another library token
 * names or a scene or an encounter shows (`lookPicturesInUse`, read with the library as the edit left it).
 */
export async function trashReplacedLookPictures(app: App, assetService: AssetService, before: TokenAsset, after: TokenLook | undefined): Promise<void> {
  const kept = new Set(lookPictures(after));
  const replaced = lookPictures(before.look).filter((path) => !kept.has(path) && path.startsWith(`${ATLAS_VTT_DIR}/`));
  if (replaced.length === 0) return;
  const remaining = await assetService.getAssets();
  const owned = tokenArtwork(remaining);
  const inUse = await lookPicturesInUse(app, assetService, { records: [before], remaining, keptArt: new Set() });
  const files = replaced.flatMap((path) => {
    const file = owned.has(path) || inUse(path) ? null : app.vault.getAbstractFileByPath(path);
    return file instanceof TFile ? [file] : [];
  });
  await trashVaultItems(app, files, (file, error) => {
    if (error) console.error('[TokenLook] Could not trash a picture the look no longer shows:', file.path, error);
  });
}
