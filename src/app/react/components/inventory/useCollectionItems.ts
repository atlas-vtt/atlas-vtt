import { useEffect, useMemo, useState } from 'react';
import type { App } from 'obsidian';
import { collectionItemRarities } from '../../../gameSystems/itemRarities';
import { toDraw, type LootDraw } from '../../../loot/lootRoller';
import type { LootItem } from '../../../loot/lootItem';
import { nameLink } from '../../../randomTables/linkedItems';
import { readRandomTables } from '../../../randomTables/tableSettings';
import { AssetService } from '../../../services/AssetService';
import { COLLECTION_SETTINGS_CHANGED } from '../../../services/assetEvents';
import { systemPresetsOf } from '../../../services/mapCollectionRules';
import type { CollectionSettings } from '../../../types/collectionSettingsTypes';
import type { RandomTableSource } from '../../../types/randomTableTypes';
import { useLootBases } from '../loot/useLootBases';
import { useNoteTables } from '../randomTables/useNoteTables';

/** The most items a search offers. */
const MAX_FOUND = 40;

/** Where the items of some collections come from, each with the settings of the collection that names it. */
interface ItemSources {
  readonly bases: ReadonlyMap<string, CollectionSettings>;
  readonly tables: ReadonlyMap<RandomTableSource, CollectionSettings>;
}

function sourcesOf(app: App, collections: readonly string[]): ItemSources {
  const bases = new Map<string, CollectionSettings>();
  const tables = new Map<RandomTableSource, CollectionSettings>();
  for (const id of collections) {
    const settings = AssetService.getInstance(app).getCollectionSettings(id);
    for (const path of settings.lootBases ?? []) if (!bases.has(path)) bases.set(path, settings);
    for (const table of readRandomTables(settings)) if (table.kind === 'items') tables.set(table, settings);
  }
  return { bases, tables };
}

export interface CollectionItems {
  readonly items: readonly LootDraw[];
  /** Every base and table has been read. */
  readonly loaded: boolean;
}

/** The items the collections' Random tables hold, in loot bases and in Items tables, as the loot roller hands them out, by name. */
export function useCollectionItems(app: App, collections: readonly string[]): CollectionItems {
  const [sources, setSources] = useState(() => sourcesOf(app, collections));
  useEffect(() => {
    const ref = app.workspace.on(COLLECTION_SETTINGS_CHANGED, () => setSources(sourcesOf(app, collections)));
    return () => app.workspace.offref(ref);
  }, [app, collections]);
  const paths = useMemo(() => [...sources.bases.keys()], [sources]);
  const tables = useMemo(() => [...sources.tables.keys()], [sources]);
  const library = useLootBases(app, paths);
  const notes = useNoteTables(app, tables);
  const items = useMemo(() => {
    const presets = systemPresetsOf(app);
    // The rows of a table are all of its note: an item is told by its name too.
    const found = new Map<string, LootDraw>();
    const add = (item: LootItem, settings: CollectionSettings | undefined): void => {
      const key = `${item.id}\n${item.name}`;
      if (settings !== undefined && item.name !== '' && !found.has(key)) found.set(key, toDraw(item, settings.lootCurrency, collectionItemRarities(settings, presets)));
    };
    for (const base of library.bases) for (const view of base.views) for (const item of view.items) add(item, sources.bases.get(base.path));
    for (const { source, table, items: rows } of notes.tables) {
      rows?.forEach((item, index) => {
        // A row whose link names no item note rolls on another table, and is no item itself.
        if (item.id !== source.path || nameLink(table?.rows[index]?.cells[0] ?? '') === null) add(item, sources.tables.get(source));
      });
    }
    return [...found.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [app, sources, library, notes.tables]);
  return { items, loaded: library.loaded && notes.loaded };
}

/** The items that say every word of `query` in their name or kind, those first whose name begins with it, then those that have it in their name; the first of all while nothing is asked for. */
export function foundItems(items: readonly LootDraw[], query: string): LootDraw[] {
  const wanted = query.trim().toLowerCase();
  const words = wanted.split(/\s+/);
  const rank = ({ name }: LootDraw): number => {
    const at = name.toLowerCase().indexOf(wanted);
    return at === 0 ? 0 : at > 0 ? 1 : 2;
  };
  return items
    .filter(({ name, type }) => words.every((word) => `${name} ${type ?? ''}`.toLowerCase().includes(word)))
    .sort((a, b) => rank(a) - rank(b))
    .slice(0, MAX_FOUND);
}
