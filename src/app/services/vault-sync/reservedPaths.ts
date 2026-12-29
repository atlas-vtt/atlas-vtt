import { ATLAS_VTT_DIR, COLLECTIONS_DIR, GLOBAL_ASSETS_DIR, collectionIdOfPath, collectionFolderPath } from '../assetPaths';
import { CAMPAIGNS_FOLDER } from '../../campaigns/campaignPaths';
import { isWithin } from '../recordFiles/recordLayout';
import { SNAPSHOTS_FOLDER } from '../../snapshots/snapshotPaths';
import { LOOT_HISTORY_FOLDER } from '../../loot/lootHistoryPaths';
import { TABLES_FOLDER } from '../../randomTables/tablePaths';

/** Folders at a collection's root that hold Atlas' own files, never assets: they lie outside every tab folder. */
const RESERVED_FOLDERS: readonly string[] = [SNAPSHOTS_FOLDER, LOOT_HISTORY_FOLDER, TABLES_FOLDER];

/**
 * Whether `path` lies in one of Atlas' own folders at a collection's root
 * (scene snapshots, loot history, table notes). The vault check never adopts, relinks or
 * claims such a file as an asset.
 */
export function isReservedCollectionPath(path: string): boolean {
  const collectionId = collectionIdOfPath(path);
  if (!collectionId) return false;
  const rest = path.slice(collectionFolderPath(collectionId).length + 1);
  return RESERVED_FOLDERS.some((folder) => rest.startsWith(`${folder}/`));
}

/**
 * Whether `path` is a file Atlas keeps for something else than an asset, wherever in the vault: the vault check, which
 * looks for a missing asset's file by its name alone, must not take it for that asset, or it would be moved, written
 * over or trashed with it. Everything of a campaign, and every JSON file in Atlas's folder that is not among the assets.
 */
export function isNeverAnAsset(path: string): boolean {
  if (isReservedCollectionPath(path) || isWithin(path, CAMPAIGNS_FOLDER)) return true;
  return path.endsWith('.json') && isWithin(path, ATLAS_VTT_DIR) && !isWithin(path, COLLECTIONS_DIR) && !isWithin(path, GLOBAL_ASSETS_DIR);
}
