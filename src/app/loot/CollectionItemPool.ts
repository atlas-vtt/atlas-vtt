import type { App, EventRef, TAbstractFile } from 'obsidian';
import { TableNoteReader, type CollectionTable } from '../randomTables/TableNoteReader';
import type { RandomTableSource } from '../types/randomTableTypes';
import { isLootBaseLoaded, LootBaseReader, type LootBase } from './LootBaseReader';
import type { LootItem } from './lootItem';

/** Kept briefly after the last inventory closes so switching tabs or characters stays instant. */
export const POOL_GRACE_MS = 15_000;
const BASE_RELOAD_DELAY_MS = 300;

export const tableSourceKey = (source: RandomTableSource): string => `${source.path}\n${source.index}\n${source.table ?? ''}\n${source.label ?? ''}`;

export interface PoolSnapshot {
  readonly baseItems: ReadonlyMap<string, readonly LootItem[]>;
  readonly tables: ReadonlyMap<string, CollectionTable>;
  readonly loaded: boolean;
}

export interface ItemPool {
  hold(basePaths: readonly string[], tableSources: readonly RandomTableSource[], active: boolean, listener?: () => void): () => void;
  read(basePaths: readonly string[], tableSources: readonly RandomTableSource[]): PoolSnapshot;
  dispose(): void;
}

interface BaseEntry {
  reader: LootBaseReader;
  items: readonly LootItem[];
  loaded: boolean;
  stale: boolean;
  holds: number;
  activeHolds: number;
  grace: number | null;
  reload: number | null;
  listeners: Set<() => void>;
}

/**
 * Shared live store of collection items for the GM's inventory search: runs one combined Bases query
 * per `.base` file through `LootBaseReader`, pauses snapshot extraction while no search list is open
 * so idle vault edits cost near nothing, shares readers across panels and popout windows, and lets
 * everything go after a short grace period or on plugin unload.
 */
function createPool(app: App): ItemPool {
  const bases = new Map<string, BaseEntry>();
  const vaultRefs: EventRef[] = [];
  let startQueue: Promise<void> = Promise.resolve();

  let tableReader: TableNoteReader | null = null;
  let tableGrace: number | null = null;
  const tableHolders = new Map<object, readonly RandomTableSource[]>();
  const tableListeners = new Set<() => void>();
  let tableKey = '';
  let tables = new Map<string, CollectionTable>();

  const clearTimer = (id: number | null): null => {
    if (id !== null) window.clearTimeout(id);
    return null;
  };

  const detachVault = (): void => {
    for (const ref of vaultRefs) app.vault.offref(ref);
    vaultRefs.length = 0;
  };

  const enqueueStart = (start: () => Promise<void>): void => {
    startQueue = startQueue.then(async () => {
      await start();
      // Yield a macrotask between query starts so Bases setup never stacks into a long task.
      await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
    });
  };

  const stopEntry = (entry: BaseEntry): void => {
    entry.grace = clearTimer(entry.grace);
    entry.reload = clearTimer(entry.reload);
    entry.reader.stop();
  };

  const dropBase = (path: string): void => {
    const entry = bases.get(path);
    if (!entry) return;
    stopEntry(entry);
    bases.delete(path);
    if (bases.size === 0) detachVault();
  };

  const reloadEntry = (path: string, entry: BaseEntry): void => {
    entry.stale = false;
    entry.loaded = false;
    entry.reader.load().catch((error: unknown) => {
      console.error(`[Atlas] Failed to read the loot base ${path}:`, error);
    });
  };

  const onBaseFile = (path: string): void => {
    const entry = bases.get(path);
    if (!entry) return;
    if (entry.holds === 0) {
      dropBase(path);
      return;
    }
    if (entry.activeHolds > 0) {
      reloadEntry(path, entry);
      return;
    }
    entry.stale = true;
    entry.reload = clearTimer(entry.reload);
    entry.reload = window.setTimeout(() => {
      entry.reload = null;
      if (entry.holds > 0 && entry.stale) reloadEntry(path, entry);
    }, BASE_RELOAD_DELAY_MS);
  };

  const onVault = (file: TAbstractFile, oldPath?: string): void => {
    onBaseFile(file.path);
    if (oldPath !== undefined) onBaseFile(oldPath);
  };

  const attachVault = (): void => {
    if (vaultRefs.length > 0) return;
    vaultRefs.push(
      app.vault.on('modify', (file) => onVault(file)),
      app.vault.on('create', (file) => onVault(file)),
      app.vault.on('delete', (file) => onVault(file)),
      app.vault.on('rename', (file, oldPath) => onVault(file, oldPath)),
    );
  };

  const acquireBase = (path: string, active: boolean, listener?: () => void): void => {
    let entry = bases.get(path);
    const fresh = entry === undefined;
    if (!entry) {
      const created: BaseEntry = {
        reader: new LootBaseReader(app, path, (base: LootBase) => {
          created.items = base.views.length === 1 ? base.views[0]!.items : base.views.flatMap((view) => view.items);
          created.loaded = isLootBaseLoaded(base);
          for (const notify of created.listeners) notify();
        }, { combined: true, enqueue: enqueueStart }),
        items: [], loaded: false, stale: false, holds: 0, activeHolds: 0,
        grace: null, reload: null, listeners: new Set(),
      };
      entry = created;
      bases.set(path, entry);
      attachVault();
    }
    entry.grace = clearTimer(entry.grace);
    entry.holds++;
    if (active) entry.activeHolds++;
    if (listener) entry.listeners.add(listener);
    if (fresh) {
      entry.reader.setActive(active);
      reloadEntry(path, entry);
    } else if (active) {
      if (entry.stale) {
        entry.reload = clearTimer(entry.reload);
        entry.reader.setActive(true);
        reloadEntry(path, entry);
      } else if (entry.activeHolds === 1) {
        entry.reader.setActive(true);
      }
    }
  };

  const releaseBase = (path: string, active: boolean, listener?: () => void): void => {
    const entry = bases.get(path);
    if (!entry) return;
    if (listener) entry.listeners.delete(listener);
    entry.holds = Math.max(0, entry.holds - 1);
    if (active) {
      entry.activeHolds = Math.max(0, entry.activeHolds - 1);
      if (entry.activeHolds === 0) entry.reader.setActive(false);
    }
    if (entry.holds === 0 && entry.grace === null) {
      entry.grace = window.setTimeout(() => {
        entry.grace = null;
        if (entry.holds === 0) dropBase(path);
      }, POOL_GRACE_MS);
    }
  };

  const dropTables = (): void => {
    tableReader?.stop();
    tableReader = null;
    tableKey = '';
    tables.clear();
  };

  const syncTables = (): void => {
    tableGrace = clearTimer(tableGrace);
    if (tableHolders.size === 0) {
      if (tableReader) {
        tableGrace = window.setTimeout(() => {
          tableGrace = null;
          if (tableHolders.size === 0) dropTables();
        }, POOL_GRACE_MS);
      }
      return;
    }
    const unique = new Map<string, RandomTableSource>();
    for (const list of tableHolders.values()) {
      for (const source of list) {
        const key = tableSourceKey(source);
        if (!unique.has(key)) unique.set(key, source);
      }
    }
    const nextKey = [...unique.keys()].sort().join('\0');
    if (tableReader && nextKey === tableKey) return;
    tableKey = nextKey;
    if (!tableReader) {
      tableReader = new TableNoteReader(app, (next) => {
        tables = new Map(next.map((table) => [tableSourceKey(table.source), table]));
        for (const notify of tableListeners) notify();
      });
    }
    tableReader.setSources([...unique.values()]);
  };

  return {
    hold(basePaths, tableSources, active, listener) {
      const uniquePaths = [...new Set(basePaths)];
      for (const path of uniquePaths) acquireBase(path, active, listener);
      const holder = tableSources.length > 0 ? {} : null;
      if (holder) {
        if (listener) tableListeners.add(listener);
        tableHolders.set(holder, tableSources);
        syncTables();
      }
      let released = false;
      return () => {
        if (released) return;
        released = true;
        for (const path of uniquePaths) releaseBase(path, active, listener);
        if (holder) {
          if (listener) tableListeners.delete(listener);
          tableHolders.delete(holder);
          syncTables();
        }
      };
    },
    read(basePaths, tableSources) {
      const baseItems = new Map<string, readonly LootItem[]>();
      let loaded = true;
      for (const path of basePaths) {
        const entry = bases.get(path);
        if (!entry || !entry.loaded || entry.stale) loaded = false;
        if (entry) baseItems.set(path, entry.items);
      }
      const foundTables = new Map<string, CollectionTable>();
      for (const source of tableSources) {
        const key = tableSourceKey(source);
        const table = tables.get(key);
        if (!table || table.status === 'loading') loaded = false;
        if (table) foundTables.set(key, table);
      }
      return { baseItems, tables: foundTables, loaded };
    },
    dispose() {
      for (const entry of bases.values()) stopEntry(entry);
      bases.clear();
      detachVault();
      tableGrace = clearTimer(tableGrace);
      tableHolders.clear();
      tableListeners.clear();
      dropTables();
    },
  };
}

const pools = new WeakMap<App, ItemPool>();

export const CollectionItemPool = {
  forApp(app: App): ItemPool {
    let pool = pools.get(app);
    if (!pool) {
      pool = createPool(app);
      pools.set(app, pool);
    }
    return pool;
  },
  release(app: App): void {
    const pool = pools.get(app);
    if (!pool) return;
    pool.dispose();
    pools.delete(app);
  },
};
