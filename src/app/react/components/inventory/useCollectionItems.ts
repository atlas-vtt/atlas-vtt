import { useEffect, useLayoutEffect, useState } from 'react';
import type { App } from 'obsidian';
import { collectionItemRarities } from '../../../gameSystems/itemRarities';
import { getLocale } from '../../../i18n';
import { CollectionItemPool, tableSourceKey, type ItemPlaces, type PooledItems } from '../../../loot/CollectionItemPool';
import type { LootItem } from '../../../loot/lootItem';
import { toDraw, type LootDraw } from '../../../loot/lootRoller';
import { nameLink } from '../../../randomTables/linkedItems';
import { readRandomTables } from '../../../randomTables/tableSettings';
import { AssetService } from '../../../services/AssetService';
import { COLLECTION_SETTINGS_CHANGED } from '../../../services/assetEvents';
import type { RandomTableSource, RarityOption } from '../../../types/randomTableTypes';
import type { SystemPreset } from '../../../types/systemPresetTypes';
import { useSystemPresets } from '../../hooks/useSystemPresets';

/** The most items a search offers. */
const MAX_FOUND = 40;
/** The tab is drawn first. */
const PREWARM_DELAY_MS = 35;

/** How a collection's items are drawn from its tables. */
interface DrawStyle {
  readonly currency: string | undefined;
  readonly rarities: readonly RarityOption[];
}

/** Where the items of some collections come from, each place with the style of the collection that names it first. */
export interface ItemSources {
  readonly bases: ReadonlyMap<string, DrawStyle>;
  readonly tables: ReadonlyMap<RandomTableSource, DrawStyle>;
  readonly places: ItemPlaces;
}

function sourcesOf(app: App, collections: readonly string[], presets: readonly SystemPreset[]): ItemSources {
  const bases = new Map<string, DrawStyle>();
  const tables = new Map<RandomTableSource, DrawStyle>();
  for (const id of collections) {
    const settings = AssetService.getInstance(app).getCollectionSettings(id);
    const style: DrawStyle = { currency: settings.lootCurrency, rarities: collectionItemRarities(settings, presets) };
    for (const path of settings.lootBases ?? []) if (!bases.has(path)) bases.set(path, style);
    for (const table of readRandomTables(settings)) if (table.kind === 'items') tables.set(table, style);
  }
  return { bases, tables, places: { bases: [...bases.keys()], tables: [...tables.keys()] } };
}

/**
 * Where the collections' items come from, following their settings and the presets. The items are read before a list
 * asks for them: once the tab that could open one is drawn and nothing else is to do.
 */
export function useItemSources(app: App, collections: readonly string[]): ItemSources {
  const { presets } = useSystemPresets(app);
  const [sources, setSources] = useState(() => sourcesOf(app, collections, presets));
  useEffect(() => {
    const update = (): void => setSources(sourcesOf(app, collections, presets));
    update();
    const ref = app.workspace.on(COLLECTION_SETTINGS_CHANGED, update);
    return () => app.workspace.offref(ref);
  }, [app, collections, presets]);
  const { places } = sources;
  useEffect(() => {
    if (places.bases.length === 0 && places.tables.length === 0) return undefined;
    let idle = 0;
    let release: (() => void) | null = null;
    const start = (): void => { release = CollectionItemPool.forApp(app).hold(places, null); };
    const timer = window.setTimeout(() => {
      // WebKit has none.
      if (typeof window.requestIdleCallback === 'function') idle = window.requestIdleCallback(start, { timeout: 150 });
      else start();
    }, PREWARM_DELAY_MS);
    return () => {
      window.clearTimeout(timer);
      if (idle !== 0) window.cancelIdleCallback(idle);
      release?.();
    };
  }, [app, places]);
  return sources;
}

export interface CollectionItems {
  readonly items: readonly LootDraw[];
  /** Every base and table has been read. */
  readonly loaded: boolean;
}

/** The items `pooled` gives with the sources' styles, by name. */
function drawItems(sources: ItemSources, pooled: PooledItems): LootDraw[] {
  // The rows of a table are all of its note: an item is told by its name too.
  const found = new Map<string, LootDraw>();
  const add = (item: LootItem, { currency, rarities }: DrawStyle): void => {
    const key = `${item.id}\n${item.name}`;
    if (item.name !== '' && !found.has(key)) found.set(key, toDraw(item, currency, rarities));
  };
  for (const base of pooled.bases) {
    const style = sources.bases.get(base.path);
    if (style !== undefined) for (const view of base.views) for (const item of view.items) add(item, style);
  }
  for (const [source, style] of sources.tables) {
    const { table, items: rows } = pooled.tables.get(tableSourceKey(source)) ?? {};
    rows?.forEach((item, index) => {
      // A row whose link names no item note rolls on another table, and is no item itself.
      if (item.id !== source.path || nameLink(table?.rows[index]?.cells[0] ?? '') === null) add(item, style);
    });
  }
  // One collator for all: `localeCompare` makes its own for every pair.
  const { compare } = new Intl.Collator(getLocale());
  return [...found.values()].sort((a, b) => compare(a.name, b.name));
}

interface Drawn extends CollectionItems {
  readonly pooled: PooledItems;
}

/** What was drawn for some sources last: a list that opens again on the same bases and tables has its items at once. */
const lastDrawn = new WeakMap<ItemSources, Drawn>();

function drawnOf(sources: ItemSources, pooled: PooledItems): Drawn {
  const last = lastDrawn.get(sources);
  const isSame = last !== undefined && last.loaded === pooled.loaded && last.pooled.tables === pooled.tables
    && last.pooled.bases.length === pooled.bases.length && last.pooled.bases.every((base, index) => base === pooled.bases[index]);
  if (isSame) return last;
  const drawn = { pooled, items: drawItems(sources, pooled), loaded: pooled.loaded };
  lastDrawn.set(sources, drawn);
  return drawn;
}

/** The items the collections' Random tables hold, in loot bases and in Items tables, as the loot roller hands them out, by name. */
export function useCollectionItems(app: App, sources: ItemSources): CollectionItems {
  const pool = CollectionItemPool.forApp(app);
  const [drawn, setDrawn] = useState(() => drawnOf(sources, pool.read(sources.places)));
  // Before the list is shown: what changed while none was open is read out as it is held, and shows at once.
  useLayoutEffect(() => {
    const read = (): void => setDrawn(drawnOf(sources, pool.read(sources.places)));
    const release = pool.hold(sources.places, read);
    read();
    return release;
  }, [pool, sources]);
  return drawn;
}

/** An item with what is searched of it, in small letters: its name, and that with its kind. */
interface SearchEntry {
  readonly item: LootDraw;
  readonly name: string;
  readonly words: string;
}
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
      return { item, name, words: `${name} ${item.type?.toLowerCase() ?? ''}` };
    });
    searchIndex.set(items, index);
  }
  const buckets: [LootDraw[], LootDraw[], LootDraw[]] = [[], [], []];
  for (const { item, name, words: said } of index) {
    if (!words.every((word) => said.includes(word))) continue;
    const at = name.indexOf(wanted);
    const rank = at === 0 ? 0 : at > 0 ? 1 : 2;
    buckets[rank].push(item);
    if (rank === 0 && buckets[0].length === MAX_FOUND) return buckets[0];
  }
  return buckets.flat().slice(0, MAX_FOUND);
}
