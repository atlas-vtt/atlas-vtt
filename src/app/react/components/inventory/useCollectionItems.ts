import { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import type { App } from 'obsidian';
import { collectionItemRarities } from '../../../gameSystems/itemRarities';
import { getLocale } from '../../../i18n';
import { CollectionItemPool, tableSourceKey } from '../../../loot/CollectionItemPool';
import type { LootItem } from '../../../loot/lootItem';
import { toDraw, type LootDraw } from '../../../loot/lootRoller';
import { nameLink } from '../../../randomTables/linkedItems';
import { readRandomTables } from '../../../randomTables/tableSettings';
import { AssetService } from '../../../services/AssetService';
import { COLLECTION_SETTINGS_CHANGED } from '../../../services/assetEvents';
import { systemPresetsOf } from '../../../services/mapCollectionRules';
import type { CollectionSettings } from '../../../types/collectionSettingsTypes';
import type { RandomTableSource, RarityOption } from '../../../types/randomTableTypes';

/** The most items a search offers. */
const MAX_FOUND = 40;
/** Delay after the Inventory tab mounts so the tab paints first before idle pre-warming starts. */
const PREWARM_DELAY_MS = 35;

/** Where the items of some collections come from, each with the settings of the collection that names it. */
interface ItemSources {
  readonly bases: ReadonlyMap<string, CollectionSettings>;
  readonly tables: ReadonlyMap<RandomTableSource, CollectionSettings>;
  readonly basePaths: readonly string[];
  readonly tableSources: readonly RandomTableSource[];
}

function sourcesOf(app: App, collections: readonly string[]): ItemSources {
  const bases = new Map<string, CollectionSettings>();
  const tables = new Map<RandomTableSource, CollectionSettings>();
  for (const id of collections) {
    const settings = AssetService.getInstance(app).getCollectionSettings(id);
    for (const path of settings.lootBases ?? []) if (!bases.has(path)) bases.set(path, settings);
    for (const table of readRandomTables(settings)) if (table.kind === 'items') tables.set(table, settings);
  }
  return { bases, tables, basePaths: [...bases.keys()], tableSources: [...tables.keys()] };
}

function useItemSources(app: App, collections: readonly string[]): ItemSources {
  const key = collections.join('\0');
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const ref = app.workspace.on(COLLECTION_SETTINGS_CHANGED, () => setVersion((n) => n + 1));
    return () => app.workspace.offref(ref);
  }, [app]);
  return useMemo(() => sourcesOf(app, key ? key.split('\0') : []), [app, key, version]);
}

function scheduleIdle(task: () => void): () => void {
  let idleId: number | null = null;
  const timer = window.setTimeout(() => {
    if (typeof window.requestIdleCallback === 'function') {
      idleId = window.requestIdleCallback(() => {
        idleId = null;
        task();
      }, { timeout: 150 });
    } else {
      task();
    }
  }, PREWARM_DELAY_MS);
  return () => {
    window.clearTimeout(timer);
    if (idleId !== null && typeof window.cancelIdleCallback === 'function') window.cancelIdleCallback(idleId);
  };
}

/** Warms the collections' bases and item tables once the Inventory tab has painted and the browser is idle. */
export function usePrewarmCollectionItems(app: App, collections: readonly string[]): void {
  const sources = useItemSources(app, collections);
  useEffect(() => {
    if (sources.basePaths.length === 0 && sources.tableSources.length === 0) return;
    let release: (() => void) | null = null;
    const cancel = scheduleIdle(() => {
      release = CollectionItemPool.forApp(app).hold(sources.basePaths, sources.tableSources, false);
    });
    return () => {
      cancel();
      release?.();
    };
  }, [app, sources]);
}

export interface CollectionItems {
  readonly items: readonly LootDraw[];
  /** Every base and table has been read. */
  readonly loaded: boolean;
}

let cachedLocale = '';
let cachedCollator: Intl.Collator | null = null;

function nameCollator(): Intl.Collator {
  const locale = getLocale();
  if (!cachedCollator || cachedLocale !== locale) {
    cachedLocale = locale;
    cachedCollator = new Intl.Collator(locale);
  }
  return cachedCollator;
}

/** The items the collections' Random tables hold, in loot bases and in Items tables, as the loot roller hands them out, by name. */
export function useCollectionItems(app: App, collections: readonly string[]): CollectionItems {
  const sources = useItemSources(app, collections);
  const pool = CollectionItemPool.forApp(app);
  const [tick, setTick] = useState(0);

  // Layout effect flushes deferred live updates before paint so an already-warm list is fresh on frame 1.
  useLayoutEffect(() => pool.hold(sources.basePaths, sources.tableSources, true, () => setTick((n) => n + 1)), [pool, sources]);

  const snapshot = useMemo(() => {
    void tick;
    return pool.read(sources.basePaths, sources.tableSources);
  }, [pool, sources, tick]);

  const items = useMemo(() => {
    const presets = systemPresetsOf(app);
    const raritiesBySettings = new Map<CollectionSettings, readonly RarityOption[]>();
    const raritiesOf = (settings: CollectionSettings): readonly RarityOption[] => {
      let rarities = raritiesBySettings.get(settings);
      if (!rarities) {
        rarities = collectionItemRarities(settings, presets);
        raritiesBySettings.set(settings, rarities);
      }
      return rarities;
    };
    // The rows of a table are all of its note: an item is told by its name too.
    const found = new Map<string, LootDraw>();
    const add = (item: LootItem, settings: CollectionSettings | undefined): void => {
      const key = `${item.id}\n${item.name}`;
      if (settings !== undefined && item.name !== '' && !found.has(key)) found.set(key, toDraw(item, settings.lootCurrency, raritiesOf(settings)));
    };
    for (const [path, settings] of sources.bases) {
      for (const item of snapshot.baseItems.get(path) ?? []) add(item, settings);
    }
    for (const [source, settings] of sources.tables) {
      const entry = snapshot.tables.get(tableSourceKey(source));
      entry?.items?.forEach((item, index) => {
        // A row whose link names no item note rolls on another table, and is no item itself.
        if (item.id !== source.path || nameLink(entry.table?.rows[index]?.cells[0] ?? '') === null) add(item, settings);
      });
    }
    const collator = nameCollator();
    return [...found.values()].sort((a, b) => collator.compare(a.name, b.name));
  }, [app, sources, snapshot]);

  return { items, loaded: snapshot.loaded };
}

interface SearchEntry {
  readonly item: LootDraw;
  readonly name: string;
  readonly hay: string;
}

const searchIndex = new WeakMap<readonly LootDraw[], readonly SearchEntry[]>();

function indexOf(items: readonly LootDraw[]): readonly SearchEntry[] {
  let index = searchIndex.get(items);
  if (!index) {
    index = items.map((item) => {
      const name = item.name.toLowerCase();
      return { item, name, hay: item.type ? `${name} ${item.type.toLowerCase()}` : name };
    });
    searchIndex.set(items, index);
  }
  return index;
}

/** The items that say every word of `query` in their name or kind, those first whose name begins with it, then those that have it in their name; the first of all while nothing is asked for. */
export function foundItems(items: readonly LootDraw[], query: string): LootDraw[] {
  const wanted = query.trim().toLowerCase();
  if (wanted === '') return items.slice(0, MAX_FOUND);
  const words = wanted.split(/\s+/);
  const index = indexOf(items);
  const prefix: LootDraw[] = [];
  const inName: LootDraw[] = [];
  const inKind: LootDraw[] = [];
  outer: for (let i = 0; i < index.length; i++) {
    const entry = index[i]!;
    for (let w = 0; w < words.length; w++) {
      if (!entry.hay.includes(words[w]!)) continue outer;
    }
    const at = entry.name.indexOf(wanted);
    if (at === 0) {
      prefix.push(entry.item);
      if (prefix.length === MAX_FOUND) return prefix;
    } else if (at > 0) {
      if (prefix.length + inName.length < MAX_FOUND) inName.push(entry.item);
    } else if (prefix.length + inName.length + inKind.length < MAX_FOUND) {
      inKind.push(entry.item);
    }
  }
  return [...prefix, ...inName, ...inKind].slice(0, MAX_FOUND);
}
