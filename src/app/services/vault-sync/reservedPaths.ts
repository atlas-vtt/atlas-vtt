import { collectionIdOfPath, collectionFolderPath } from '../assetPaths';
import { isLibraryOwnFile } from '../library/libraryPaths';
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
 * Whether the vault check may take `path`, found by its name alone, for the file of an asset that misses its own. JSON is
 * an asset's only among the assets of a collection: anywhere else it is a campaign's, another record of Atlas's or
 * someone's own, which the asset would then write over or take to the trash.
 */
export function isClaimable(path: string): boolean {
  if (isReservedCollectionPath(path)) return false;
  return !path.toLowerCase().endsWith('.json') || (collectionIdOfPath(path) !== null && !isLibraryOwnFile(path));
}
