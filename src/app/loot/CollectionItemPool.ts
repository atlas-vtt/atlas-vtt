import type { App, EventRef, TAbstractFile } from 'obsidian';
import { TableNoteReader, type CollectionTable } from '../randomTables/TableNoteReader';
import type { RandomTableSource } from '../types/randomTableTypes';
import { isLootBaseLoaded, LootBaseReader, type LootBase } from './LootBaseReader';

/** Kept briefly after the last inventory closes so switching tabs or characters stays instant. */
export const POOL_GRACE_MS = 15_000;

export const tableSourceKey = (source: RandomTableSource): string => `${source.path}\n${source.index}\n${source.table ?? ''}\n${source.label ?? ''}`;

export type PoolSnapshot = readonly [bases: readonly LootBase[], tables: ReadonlyMap<string, CollectionTable>, loaded: boolean];

type Pool = readonly [
  hold: (basePaths: readonly string[], tableSources: readonly RandomTableSource[], active: boolean, listener?: () => void) => () => void,
  read: (basePaths: readonly string[], tableSources: readonly RandomTableSource[]) => PoolSnapshot,
  dispose: () => void,
];

/**
 * Shared live store of collection items for the GM's inventory search: runs one combined Bases query
 * per `.base` file through `LootBaseReader`, pauses snapshot extraction while no search list is open
 * so idle vault edits cost near nothing, shares readers across panels and popout windows, and lets
 * everything go after a short grace period or on plugin unload.
 */
function createPool(app: App): Pool {
  // Tuple fields stay unnamed in the bundle so internal pool state costs minimal bytes.
  type Slot = [
    reader: LootBaseReader,
    base: LootBase | null,
    holds: number,
    active: number,
    stale: boolean,
    grace: number | undefined,
    reload: number | undefined,
    listeners: Set<() => void>,
  ];
  const bases = new Map<string, Slot>();
  const vaultRefs: EventRef[] = [];
  let queue: Promise<void> = Promise.resolve();

  let tableReader: TableNoteReader | null = null;
  let tableGrace: number | undefined;
  const tableHolders = new Map<object, readonly RandomTableSource[]>();
  const tableListeners = new Set<() => void>();
  let tableKey = '';
  let tables = new Map<string, CollectionTable>();

  const clear = (id: number | undefined): undefined => {
    window.clearTimeout(id);
    return undefined;
  };
  const detachVault = (): void => {
    for (const ref of vaultRefs.splice(0)) app.vault.offref(ref);
  };
  const enqueue = (start: () => Promise<void>): void => {
    queue = queue.then(async () => {
      await start();
      // Yield a macrotask between query starts so Bases setup never stacks into a long task.
      await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
    });
  };
  const stopSlot = (slot: Slot): void => {
    slot[5] = clear(slot[5]);
    slot[6] = clear(slot[6]);
    slot[0].stop();
  };
  const dropBase = (path: string): void => {
    const slot = bases.get(path);
    if (!slot) return;
    stopSlot(slot);
    bases.delete(path);
    if (bases.size === 0) detachVault();
  };
  const reloadBase = (slot: Slot): void => {
    slot[4] = false;
    slot[1] = null;
    void slot[0].load();
  };
  const onFile = (path: string): void => {
    const slot = bases.get(path);
    if (!slot) return;
    if (slot[2] === 0) return dropBase(path);
    if (slot[3] > 0) return reloadBase(slot);
    slot[4] = true;
    slot[6] = clear(slot[6]);
    slot[6] = window.setTimeout(() => { if (slot[2] > 0 && slot[4]) reloadBase(slot); }, 300);
  };
  const onVault = (file: TAbstractFile, oldPath?: string): void => {
    onFile(file.path);
    if (oldPath) onFile(oldPath);
  };
  const dropTables = (): void => {
    tableReader?.stop();
    tableReader = null;
    tableKey = '';
    tables.clear();
  };
  const syncTables = (): void => {
    tableGrace = clear(tableGrace);
    if (tableHolders.size === 0) {
      if (tableReader) tableGrace = window.setTimeout(() => { if (tableHolders.size === 0) dropTables(); }, POOL_GRACE_MS);
      return;
    }
    const unique = new Map<string, RandomTableSource>();
    for (const list of tableHolders.values()) for (const source of list) unique.set(tableSourceKey(source), source);
    const nextKey = [...unique.keys()].sort().join('\0');
    if (tableReader && nextKey === tableKey) return;
    tableKey = nextKey;
    tableReader ??= new TableNoteReader(app, (next) => {
      tables = new Map(next.map((table) => [tableSourceKey(table.source), table]));
      for (const notify of tableListeners) notify();
    });
    tableReader.setSources([...unique.values()]);
  };

  return [
    (basePaths, tableSources, active, listener) => {
      const unique = [...new Set(basePaths)];
      for (const path of unique) {
        let slot = bases.get(path);
        const fresh = slot === undefined;
        if (!slot) {
          const listeners = new Set<() => void>();
          const created: Slot = [
            new LootBaseReader(app, path, (next) => {
              created[1] = next;
              for (const notify of listeners) notify();
            }, { combined: true, enqueue }),
            null, 0, 0, false, undefined, undefined, listeners,
          ];
          slot = created;
          bases.set(path, slot);
          if (vaultRefs.length === 0) {
            vaultRefs.push(app.vault.on('modify', onVault), app.vault.on('create', onVault), app.vault.on('delete', onVault), app.vault.on('rename', onVault));
          }
        }
        slot[5] = clear(slot[5]);
        slot[2]++;
        if (active) slot[3]++;
        if (listener) slot[7].add(listener);
        if (fresh) {
          slot[0].setActive(active);
          reloadBase(slot);
        } else if (active) {
          if (slot[4]) {
            slot[6] = clear(slot[6]);
            slot[0].setActive(true);
            reloadBase(slot);
          } else if (slot[3] === 1) {
            slot[0].setActive(true);
          }
        }
      }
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
        for (const path of unique) {
          const slot = bases.get(path);
          if (!slot) continue;
          if (listener) slot[7].delete(listener);
          if (active && --slot[3] === 0) slot[0].setActive(false);
          if (--slot[2] === 0 && slot[5] === undefined) {
            slot[5] = window.setTimeout(() => { if (slot[2] === 0) dropBase(path); }, POOL_GRACE_MS);
          }
        }
        if (holder) {
          if (listener) tableListeners.delete(listener);
          tableHolders.delete(holder);
          syncTables();
        }
      };
    },
    (basePaths, tableSources) => {
      const found: LootBase[] = [];
      let loaded = true;
      for (const path of basePaths) {
        const slot = bases.get(path);
        if (!slot?.[1] || slot[4] || !isLootBaseLoaded(slot[1])) loaded = false;
        if (slot?.[1]) found.push(slot[1]);
      }
      for (const source of tableSources) {
        const table = tables.get(tableSourceKey(source));
        if (!table || table.status === 'loading') loaded = false;
      }
      return [found, tables, loaded];
    },
    () => {
      for (const slot of bases.values()) stopSlot(slot);
      bases.clear();
      detachVault();
      tableGrace = clear(tableGrace);
      tableHolders.clear();
      tableListeners.clear();
      dropTables();
    },
  ];
}

const pools = new WeakMap<App, Pool>();
const poolFor = (app: App): Pool => {
  let pool = pools.get(app);
  if (!pool) pools.set(app, pool = createPool(app));
  return pool;
};

/** Holds the given bases and table sources alive in the app's shared pool until the returned release callback runs. */
export const holdCollectionItems = (
  app: App,
  basePaths: readonly string[],
  tableSources: readonly RandomTableSource[],
  active: boolean,
  listener?: () => void,
): (() => void) => poolFor(app)[0](basePaths, tableSources, active, listener);

/** Reads the app's shared pool for the given bases and table sources. */
export const readCollectionItems = (
  app: App,
  basePaths: readonly string[],
  tableSources: readonly RandomTableSource[],
): PoolSnapshot => poolFor(app)[1](basePaths, tableSources);

/** Stops every query, timer and listener held for `app` (called on plugin unload). */
export const releaseCollectionItemPool = (app: App): void => {
  pools.get(app)?.[2]();
  pools.delete(app);
};
