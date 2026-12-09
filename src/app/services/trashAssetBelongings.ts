import { TFile, type App } from 'obsidian';
import type { Asset, AssetService, SceneAsset } from './AssetService';
import { belongingsOf, tokenArtwork, trashedOnDelete, type Belonging } from './assetBelongings';
import { CollectionReferenceCollector, mapPathInRecord } from './collectionBundle/collectionReferences';
import { trashMapMemories } from '../campaigns/exploredFolders';
import { encounterThumbnailPath } from '../encounters/encounterThumbnailFile';
import { trashSceneSnapshots } from '../snapshots/sceneSnapshotFolders';
import { inPool } from '../utils/inPool';
import { trashVaultItems } from '../utils/trashVaultItem';
import { assetFilePath } from './vault-sync/assetFiles';

const RECORD_READ_CONCURRENCY = 8;

/**
 * Trashes the files a deleted asset leaves behind (`belongingsOf`, `trashedOnDelete`), and for a
 * scene its snapshots and what players explored of its map in every campaign. `others` is every
 * asset of the index; a shared file stays while one of them or a note still uses it.
 */
export function trashAssetBelongings(app: App, assetService: AssetService, asset: Asset, others: readonly Asset[]): Promise<void> {
  return trashAssetsBelongings(app, assetService, [asset], others);
}

/**
 * Trashes the files a batch of deleted assets leaves behind in a single pass: computes token
 * artwork ownership and map/scene references once against the remaining library, deduplicates
 * file paths, and trashes them with bounded concurrency.
 */
export async function trashAssetsBelongings(
  app: App,
  assetService: AssetService,
  deleting: readonly Asset[],
  allAssets: readonly Asset[],
): Promise<void> {
  if (deleting.length === 0) return;

  const deletingIds = new Set(deleting.map((asset) => asset.id));
  const remaining = allAssets.filter((asset) => !deletingIds.has(asset.id));

  // Read before anything goes: an older record names its scene's map only in its JSON.
  const scenes = deleting.filter((asset): asset is SceneAsset => asset.type === 'scene');
  const sceneMapPaths = new Map<string, string | undefined>();
  await inPool(scenes, RECORD_READ_CONCURRENCY, async (scene) => {
    const mapPath = scene.data ? scene.data.mapPath : await mapPathInRecord(app, assetFilePath(scene));
    sceneMapPaths.set(scene.id, mapPath);
  });

  const entries = deleting.map((asset): { asset: Asset; mapPath: string | undefined; belongings: Belonging[] } => {
    const mapPath = asset.type === 'scene' ? sceneMapPaths.get(asset.id) : undefined;
    return { asset, mapPath, belongings: belongingsOf(asset, { mapPath }) };
  });

  const needsMapCheck = entries.some(({ asset, belongings }) => asset.type === 'map' && belongings.some((file) => file.shared));
  const mapInUse = needsMapCheck ? await mapFilesInUse(app, assetService, remaining) : (): boolean => false;
  const needsEncounterCheck = entries.some(({ asset, belongings }) => asset.type === 'encounter' && belongings.some((file) => file.shared));
  const encounterThumbnailsInUse = needsEncounterCheck ? remainingEncounterThumbnails(remaining) : new Set<string>();
  const ownedByOthers = tokenArtwork(remaining);

  const pathsToTrash = new Set<string>();
  for (const { asset, mapPath, belongings } of entries) {
    const stillUsed = sharedFilePredicate(asset, mapInUse, encounterThumbnailsInUse);
    for (const path of trashedOnDelete(belongings, stillUsed, ownedByOthers)) {
      if (path === mapPath && !closeMarkdownLeaves(app, path)) continue;
      pathsToTrash.add(path);
    }
  }

  const filesToTrash: TFile[] = [];
  for (const path of pathsToTrash) {
    const file = app.vault.getAbstractFileByPath(path);
    if (file instanceof TFile) filesToTrash.push(file);
  }
  await trashVaultItems(app, filesToTrash, (file, error) => {
    if (error) console.error('[AssetService] Error deleting file:', file.path, error);
  });

  for (const scene of scenes) {
    const mapPath = sceneMapPaths.get(scene.id);
    try {
      await trashSceneSnapshots(app, scene);
      if (mapPath !== undefined) await trashMapMemories(app, mapPath);
    } catch (error) {
      console.error('[AssetService] Error deleting scene snapshots:', error);
    }
  }
}

function sharedFilePredicate(
  asset: Asset,
  mapInUse: (path: string) => boolean,
  encounterThumbnailsInUse: ReadonlySet<string>,
): (path: string) => boolean {
  if (asset.type === 'map') return mapInUse;
  if (asset.type === 'encounter') return (path) => encounterThumbnailsInUse.has(path);
  return () => false;
}

function remainingEncounterThumbnails(remaining: readonly Asset[]): Set<string> {
  const thumbnails = new Set<string>();
  for (const asset of remaining) {
    if (asset.type !== 'encounter') continue;
    const path = encounterThumbnailPath(asset.thumbnailUrl);
    if (path) thumbnails.add(path);
  }
  return thumbnails;
}

/**
 * Another map (copies share the image), a scene of any collection (a level's map or roof, a
 * snapshot) or a note's link may use a map's files. A scene whose map is gone or unreadable, as
 * while a sync is under way, may show them too, so then every file counts as used.
 */
async function mapFilesInUse(app: App, assetService: AssetService, remaining: readonly Asset[]): Promise<(path: string) => boolean> {
  const users = remaining.filter((asset) => asset.type === 'map' || asset.type === 'scene');
  try {
    const { files, unreadScenes } = await new CollectionReferenceCollector(app, assetService).collect(users);
    if (unreadScenes.length > 0) {
      console.warn('[AssetService] Keeping a deleted map\'s files: scenes whose maps cannot be read may use them:', unreadScenes.map((scene) => scene.name));
      return () => true;
    }
    const used = new Set(files.map((file) => file.vaultPath));
    // Read here, inside the catch: the answer handed back is asked while files already go and must not fail.
    const linked = new Set(Object.values(app.metadataCache.resolvedLinks).flatMap((links) => Object.keys(links)));
    return (path) => used.has(path) || linked.has(path);
  } catch (error) {
    console.error('[AssetService] Could not tell whether a deleted map\'s image is still used; keeping it:', error);
    return () => true;
  }
}

/**
 * Atlas closes the scene's tab when the vault reports the deletion (`vaultSync`); a markdown leaf showing the
 * file goes here. False when a leaf could not be asked or closed: the file then stays, and the delete goes on.
 */
function closeMarkdownLeaves(app: App, path: string): boolean {
  if (!(app.vault.getAbstractFileByPath(path) instanceof TFile)) return true;
  try {
    for (const leaf of app.workspace.getLeavesOfType('markdown')) {
      if (leaf.view?.getState?.()?.file === path) leaf.detach();
    }
    return true;
  } catch (error) {
    console.error('[AssetService] Error deleting scene map file:', error);
    return false;
  }
}
