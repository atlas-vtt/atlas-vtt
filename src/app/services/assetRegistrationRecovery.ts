import type { App } from 'obsidian';
import { isAssetMetadata } from './assetMetadataGuards';
import type { Asset, AssetMetadata, MapAsset, TokenAsset } from './AssetService';
import { getDataFilePath } from '../utils/dataFileMigration';
import { recordFilePath } from './vault-sync/assetFiles';
import { t } from '../i18n';

export class AssetRegistrationUncertainError extends Error {
  constructor() {
    super(t('recovery.uncertain'));
    this.name = 'AssetRegistrationUncertainError';
  }
}

/** A batch of tokens alone or of maps alone: one write of the cache holds all of it, so the cache can tell whether the batch was saved. */
export function isCheckableBatch(assets: readonly Asset[]): assets is readonly (TokenAsset | MapAsset)[] {
  const [first] = assets;
  return first !== undefined && (first.type === 'token' || first.type === 'map') && assets.every((asset) => asset.type === first.type);
}

/** The records of the cache on disk, or null where Atlas has written none; throws while it cannot be read. */
async function cachedRecords(app: App): Promise<AssetMetadata['assets'] | null> {
  const primary = getDataFilePath('atlas-vtt/assets-metadata.json');
  const path = await app.vault.adapter.exists(primary) ? primary : 'atlas-vtt/assets-metadata.json';
  if (!await app.vault.adapter.exists(path)) return null;
  const data: unknown = JSON.parse(await app.vault.adapter.read(path));
  if (!isAssetMetadata(data)) throw new Error('Invalid asset metadata');
  return data.assets;
}

function holds(records: AssetMetadata['assets'], asset: TokenAsset | MapAsset): boolean {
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
    throw new AssetRegistrationUncertainError();
  }
}

/**
 * The registered assets Atlas started again would find: those whose record file is in the vault, and those the
 * cache on disk names as they are. While the cache cannot be read, only the former.
 */
export async function storedRegistrations(app: App, assets: readonly (TokenAsset | MapAsset)[]): Promise<ReadonlySet<TokenAsset | MapAsset>> {
  const filed = await Promise.all(assets.map((asset) => app.vault.adapter.exists(recordFilePath(asset))));
  const records = filed.every(Boolean) ? null : await cachedRecords(app).catch(() => null);
  return new Set(assets.filter((asset, i) => filed[i] || (records !== null && holds(records, asset))));
}
