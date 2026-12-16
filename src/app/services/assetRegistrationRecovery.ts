import type { App } from 'obsidian';
import { isAssetMetadata } from './assetMetadataGuards';
import type { Asset, MapAsset, TokenAsset } from './AssetService';
import { getDataFilePath } from '../utils/dataFileMigration';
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

/**
 * Whether the cache holds a batch whose save threw although no record file failed: every one was
 * written, or none was owed because an automatic pass such as the vault check ran and writes them
 * when it ends. Then the write of the cache itself failed, and nobody knows whether it landed.
 */
export async function wasRegistrationSaved(app: App, assets: readonly (TokenAsset | MapAsset)[]): Promise<boolean> {
  try {
    const primary = getDataFilePath('atlas-vtt/assets-metadata.json');
    const path = await app.vault.adapter.exists(primary) ? primary : 'atlas-vtt/assets-metadata.json';
    if (!await app.vault.adapter.exists(path)) return false;
    const data: unknown = JSON.parse(await app.vault.adapter.read(path));
    if (!isAssetMetadata(data)) throw new Error('Invalid asset metadata');
    return assets.every((asset) => {
      const saved = data.assets[asset.id];
      if (asset.type === 'map') return saved?.type === 'map' && saved.mapFilePath === asset.mapFilePath;
      return saved?.type === 'token' && saved.imagePath === asset.imagePath && saved.statblockPath === asset.statblockPath;
    });
  } catch {
    throw new AssetRegistrationUncertainError();
  }
}
