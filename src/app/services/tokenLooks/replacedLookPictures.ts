import { TFile, type App } from 'obsidian';
import { lookPictures } from '../../tokenLooks/lookPictures';
import type { TokenLook } from '../../tokenLooks/lookTypes';
import { trashVaultItems } from '../../utils/trashVaultItem';
import type { AssetService, TokenAsset } from '../AssetService';
import { tokenArtwork } from '../assetBelongings';
import { madeForLook } from '../assetImageFiles';
import { lookPicturesInUse } from './lookPicturesInUse';

/**
 * Trashes the pictures a library token's look named before an edit (`before`) and names no more (`after`), where
 * nothing still shows them: only those Atlas wrote for a look (`madeForLook`), as a delete does, and none another
 * library token names or a scene or an encounter shows (`lookPicturesInUse`, read with the library as the edit left it).
 */
export function trashReplacedLookPictures(app: App, assetService: AssetService, before: TokenAsset, after: TokenLook | undefined): Promise<void> {
  return trashLookPicturesOf(app, assetService, [before], new Set(lookPictures(after)));
}

/** `trashReplacedLookPictures` for tokens edited together, once all their records are stored: one can have taken what another gave up. `kept` stay. */
export async function trashLookPicturesOf(app: App, assetService: AssetService, before: readonly TokenAsset[], kept: ReadonlySet<string>): Promise<void> {
  const replaced = [...new Set(before.flatMap((token) => lookPictures(token.look)))].filter((path) => !kept.has(path) && madeForLook(path));
  if (replaced.length === 0) return;
  const remaining = await assetService.getAssets();
  const owned = tokenArtwork(remaining);
  // Skip scanning scenes and snapshots when every look picture is still owned by a library token (e.g. renames, tags, colour).
  const candidates = replaced.filter((path) => !owned.has(path));
  if (candidates.length === 0) return;
  const inUse = await lookPicturesInUse(app, assetService, { records: [...before], remaining, keptArt: new Set() });
  const files = candidates.flatMap((path) => {
    const file = inUse(path) ? null : app.vault.getAbstractFileByPath(path);
    return file instanceof TFile ? [file] : [];
  });
  await trashVaultItems(app, files, (file, error) => {
    if (error) console.error('[TokenLook] Could not trash a picture the look no longer shows:', file.path, error);
  });
}
