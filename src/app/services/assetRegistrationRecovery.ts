import type { App } from 'obsidian';
import { isAssetMetadata } from './assetMetadataGuards';
import type { Asset, AssetMetadata, MapAsset, TokenAsset } from './AssetService';
import { getDataFilePath } from '../utils/dataFileMigration';
import { t } from '../i18n';
import { wholeFileAt } from '../plugin/wholeFiles';
import { LEGACY_INDEX_FILE } from './library/libraryPaths';

export class AssetRegistrationUncertainError extends Error {
  /** The records whose registration is in doubt. */
  readonly records: readonly (TokenAsset | MapAsset)[];

  constructor(records: readonly (TokenAsset | MapAsset)[] = []) {
    super(t('recovery.uncertain'));
    this.name = 'AssetRegistrationUncertainError';
    this.records = records;
  }
}

/** A batch of tokens alone or of maps alone: one write of the cache holds all of it, so the cache can tell whether the batch was saved. */
export function isCheckableBatch(assets: readonly Asset[]): assets is readonly (TokenAsset | MapAsset)[] {
  const [first] = assets;
  return first !== undefined && (first.type === 'token' || first.type === 'map') && assets.every((asset) => asset.type === first.type);
}

/** The records of the cache on disk, or null where Atlas has written none; throws while it cannot be read. */
export async function cachedRecords(app: App): Promise<AssetMetadata['assets'] | null> {
  const primary = getDataFilePath(LEGACY_INDEX_FILE);
  const path = (await wholeFileAt(app.vault.adapter, primary)) ?? LEGACY_INDEX_FILE;
  if (!await app.vault.adapter.exists(path)) return null;
  const data: unknown = JSON.parse(await app.vault.adapter.read(path));
  if (!isAssetMetadata(data)) throw new Error('Invalid asset metadata');
  return data.assets;
}

/** Whether the cache's `records` name `asset` as it is. */
export function holds(records: AssetMetadata['assets'], asset: TokenAsset | MapAsset): boolean {
  const saved = records[asset.id];
  if (asset.type === 'map') return saved?.type === 'map' && saved.mapFilePath === asset.mapFilePath;
  return saved?.type === 'token' && saved.imagePath === asset.imagePath && saved.statblockPath === asset.statblockPath;
}

/**
 * Whether the cache holds a batch whose save threw although no record file failed: every one was
 * written, or none was owed because an automatic pass such as the vault check ran and writes them
 * when it ends. Then the write of the cache itself failed, and nobody knows whether it landed.
 */
export async function wasRegistrationSaved(app: App, assets: readonly (TokenAsset | MapAsset)[]): Promise<boolean> {
  try {
    const records = await cachedRecords(app);
    return records !== null && assets.every((asset) => holds(records, asset));
  } catch {
    throw new AssetRegistrationUncertainError(assets);
  }
}

