import { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import type { App } from 'obsidian';
import { collectionItemRarities } from '../../../gameSystems/itemRarities';
import { getLocale } from '../../../i18n';
import { holdCollectionItems, readCollectionItems, tableSourceKey } from '../../../loot/CollectionItemPool';
import type { LootItem } from '../../../loot/lootItem';
import { toDraw, type LootDraw } from '../../../loot/lootRoller';
import { nameLink } from '../../../randomTables/linkedItems';
import { readRandomTables } from '../../../randomTables/tableSettings';
import { AssetService } from '../../../services/AssetService';
import { COLLECTION_SETTINGS_CHANGED } from '../../../services/assetEvents';
import { systemPresetsOf } from '../../../services/mapCollectionRules';
import type { RandomTableSource, RarityOption } from '../../../types/randomTableTypes';

/** The most items a search offers. */
const MAX_FOUND = 40;
/** Delay after the Inventory tab mounts so the tab paints first before idle pre-warming starts. */
const PREWARM_DELAY_MS = 35;

type DrawStyle = readonly [string | undefined, readonly RarityOption[]];
type ItemSources = readonly [ReadonlyMap<string, DrawStyle>, ReadonlyMap<RandomTableSource, DrawStyle>, readonly string[], readonly RandomTableSource[]];

function sourcesOf(app: App, collections: readonly string[]): ItemSources {
  const presets = systemPresetsOf(app);
  const bases = new Map<string, DrawStyle>();
  const tables = new Map<RandomTableSource, DrawStyle>();
  for (const id of collections) {
    const settings = AssetService.getInstance(app).getCollectionSettings(id);
    const style: DrawStyle = [settings.lootCurrency, collectionItemRarities(settings, presets)];
    for (const path of settings.lootBases ?? []) if (!bases.has(path)) bases.set(path, style);
    for (const table of readRandomTables(settings)) if (table.kind === 'items') tables.set(table, style);
  }
  return [bases, tables, [...bases.keys()], [...tables.keys()]];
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

/** Warms the collections' bases and item tables once the Inventory tab has painted and the browser is idle. */
export function usePrewarmCollectionItems(app: App, collections: readonly string[]): void {
  const [, , paths, list] = useItemSources(app, collections);
  useEffect(() => {
    if (paths.length === 0 && list.length === 0) return;
    let idleId: number | null = null;
    let release: (() => void) | null = null;
    const start = (): void => { release = holdCollectionItems(app, paths, list, false); };
    const timer = window.setTimeout(() => {
      if (typeof window.requestIdleCallback === 'function') idleId = window.requestIdleCallback(start, { timeout: 150 });
      else start();
    }, PREWARM_DELAY_MS);
    return () => {
      window.clearTimeout(timer);
      if (idleId !== null) window.cancelIdleCallback?.(idleId);
      release?.();
    };
  }, [app, paths, list]);
}

export interface CollectionItems {
  readonly items: readonly LootDraw[];
  /** Every base and table has been read. */
  readonly loaded: boolean;
}

/** The items the collections' Random tables hold, in loot bases and in Items tables, as the loot roller hands them out, by name. */
export function useCollectionItems(app: App, collections: readonly string[]): CollectionItems {
  const [baseStyles, tableStyles, paths, list] = useItemSources(app, collections);
  const [tick, setTick] = useState(0);

  // Layout effect flushes deferred live updates before paint so an already-warm list is fresh on frame 1.
  useLayoutEffect(() => holdCollectionItems(app, paths, list, true, () => setTick((n) => n + 1)), [app, paths, list]);

  const [bases, tables, loaded] = useMemo(() => {
    void tick;
    return readCollectionItems(app, paths, list);
  }, [app, paths, list, tick]);

  const items = useMemo(() => {
    const found = new Map<string, LootDraw>();
    const add = (item: LootItem, style: DrawStyle | undefined): void => {
      const key = `${item.id}\n${item.name}`;
      if (style !== undefined && item.name !== '' && !found.has(key)) found.set(key, toDraw(item, style[0], style[1]));
    };
    for (const base of bases) {
      const style = baseStyles.get(base.path);
      for (const view of base.views) for (const item of view.items) add(item, style);
    }
    for (const [source, style] of tableStyles) {
      const entry = tables.get(tableSourceKey(source));
      entry?.items?.forEach((item, index) => {
        // A row whose link names no item note rolls on another table, and is no item itself.
        if (item.id !== source.path || nameLink(entry.table?.rows[index]?.cells[0] ?? '') === null) add(item, style);
      });
    }
    const compare = new Intl.Collator(getLocale()).compare;
    return [...found.values()].sort((a, b) => compare(a.name, b.name));
  }, [baseStyles, tableStyles, bases, tables]);

  return { items, loaded };
}

type SearchEntry = readonly [LootDraw, string, string];
const searchIndex = new WeakMap<readonly LootDraw[], readonly SearchEntry[]>();

/** The items that say every word of `query` in their name or kind, those first whose name begins with it, then those that have it in their name; the first of all while nothing is asked for. */
export function foundItems(items: readonly LootDraw[], query: string): LootDraw[] {
  const wanted = query.trim().toLowerCase();
  if (wanted === '') return items.slice(0, MAX_FOUND);
  const words = wanted.split(/\s+/);
  let index = searchIndex.get(items);
  if (!index) {
    index = items.map((item) => {
      const name = item.name.toLowerCase();
      return [item, name, item.type ? `${name} ${item.type.toLowerCase()}` : name] as const;
    });
    searchIndex.set(items, index);
  }
  const buckets: [LootDraw[], LootDraw[], LootDraw[]] = [[], [], []];
  for (const [item, name, hay] of index) {
    if (!words.every((word) => hay.includes(word))) continue;
    const at = name.indexOf(wanted);
    const rank = at === 0 ? 0 : at > 0 ? 1 : 2;
    buckets[rank].push(item);
    if (rank === 0 && buckets[0].length === MAX_FOUND) return buckets[0];
  }
  return buckets.flat().slice(0, MAX_FOUND);
}
