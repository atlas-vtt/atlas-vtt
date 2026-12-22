import { useEffect, useMemo, useState } from 'react';
import type { App } from 'obsidian';
import { collectionItemRarities } from '../../../gameSystems/itemRarities';
import { toDraw, type LootDraw } from '../../../loot/lootRoller';
import { AssetService } from '../../../services/AssetService';
import { COLLECTION_SETTINGS_CHANGED } from '../../../services/assetEvents';
import { systemPresetsOf } from '../../../services/mapCollectionRules';
import type { CollectionSettings } from '../../../types/collectionSettingsTypes';
import { useLootBases } from '../loot/useLootBases';

/** The most items a search offers. */
const MAX_FOUND = 40;

/** Each loot base of the vault with the settings of the collection that rolls on it. */
function lootBasesOf(app: App): Map<string, CollectionSettings> {
  const assets = AssetService.getInstance(app);
  const bases = new Map<string, CollectionSettings>();
  for (const { id } of assets.loadedCollections()) {
    const settings = assets.getCollectionSettings(id);
    for (const path of settings.lootBases ?? []) if (!bases.has(path)) bases.set(path, settings);
  }
  return bases;
}

/** Every item of the vault's loot bases, as the loot roller hands it out, by name. */
export function useVaultItems(app: App): readonly LootDraw[] {
  const [bases, setBases] = useState(() => lootBasesOf(app));
  useEffect(() => {
    const ref = app.workspace.on(COLLECTION_SETTINGS_CHANGED, () => setBases(lootBasesOf(app)));
    return () => app.workspace.offref(ref);
  }, [app]);
  const paths = useMemo(() => [...bases.keys()], [bases]);
  const library = useLootBases(app, paths);
  return useMemo(() => {
    const presets = systemPresetsOf(app);
    const items = new Map<string, LootDraw>();
    for (const base of library.bases) {
      const settings = bases.get(base.path);
      if (settings === undefined) continue;
      for (const item of base.views.flatMap((view) => view.items)) {
        if (!items.has(item.id)) items.set(item.id, toDraw(item, settings.lootCurrency, collectionItemRarities(settings, presets)));
      }
    }
    return [...items.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [app, bases, library]);
}

/** The items a search finds: those whose name begins with it first, then those that hold it. */
export function foundItems(items: readonly LootDraw[], query: string): LootDraw[] {
  const wanted = query.trim().toLowerCase();
  if (wanted === '') return [];
  const at = (item: LootDraw): number => item.name.toLowerCase().indexOf(wanted);
  return items.filter((item) => at(item) >= 0).sort((a, b) => Number(at(a) > 0) - Number(at(b) > 0)).slice(0, MAX_FOUND);
}
