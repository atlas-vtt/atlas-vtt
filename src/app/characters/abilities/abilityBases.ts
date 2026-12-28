import type { App } from 'obsidian';
import { AssetService } from '../../services/AssetService';

/** Whether a collection keeps its ready abilities in the base. */
export function isAbilityBase(app: App, basePath: string): boolean {
  const assets = AssetService.getInstance(app);
  return assets.loadedCollections().some((collection) => assets.getCollectionSettings(collection.id).abilityBases?.includes(basePath) === true);
}
