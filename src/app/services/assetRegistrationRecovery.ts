import type { App } from 'obsidian';
import { isAssetMetadata } from './assetMetadataGuards';
import type { MapAsset, TokenAsset } from './AssetService';
import { getDataFilePath } from '../utils/dataFileMigration';
import { t } from '../i18n';

export class AssetRegistrationUncertainError extends Error {
  constructor() {
    super(t('recovery.uncertain'));
    this.name = 'AssetRegistrationUncertainError';
  }
}

/** A failed legacy mirror write does not undo a successful authoritative save. */
export async function wasRegistrationSaved(app: App, asset: TokenAsset | MapAsset): Promise<boolean> {
  try {
    const primary = getDataFilePath('atlas-vtt/assets-metadata.json');
    const path = await app.vault.adapter.exists(primary) ? primary : 'atlas-vtt/assets-metadata.json';
    if (!await app.vault.adapter.exists(path)) return false;
    const data: unknown = JSON.parse(await app.vault.adapter.read(path));
    if (!isAssetMetadata(data)) throw new Error('Invalid asset metadata');
    const saved = data.assets[asset.id];
    if (asset.type === 'map') return saved?.type === 'map' && saved.mapFilePath === asset.mapFilePath;
    return saved?.type === 'token' && saved.imagePath === asset.imagePath && saved.statblockPath === asset.statblockPath;
  } catch {
    throw new AssetRegistrationUncertainError();
  }
}
