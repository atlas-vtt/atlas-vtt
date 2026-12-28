import type { App, EventRef, TAbstractFile } from 'obsidian';
import { TableNoteReader, type CollectionTable } from '../randomTables/TableNoteReader';
import type { RandomTableSource } from '../types/randomTableTypes';
import { isLootBaseLoaded, LootBaseReader, type LootBase } from './LootBaseReader';

/** Kept briefly after the last inventory closes, so another tab or character has its items at once. */
export const POOL_GRACE_MS = 15_000;
/** A base being written changes many times in a row: with no list open it is read again once it rests. */
const RELOAD_MS = 300;

export const tableSourceKey = (source: RandomTableSource): string => JSON.stringify([source.path, source.index, source.table, source.label]);

/** Where items come from: loot bases by their path, and tables in notes. */
export interface ItemPlaces {
  readonly bases: readonly string[];
  readonly tables: readonly RandomTableSource[];
}

/** What the pool holds of some places. */
export interface PooledItems {
  readonly bases: readonly LootBase[];
  /** By `tableSourceKey`. */
  readonly tables: ReadonlyMap<string, CollectionTable>;
  /** Every base and table asked for has been read. */
  readonly loaded: boolean;
}

/** Who holds places: a list that is open and hears of changes, or a panel that only keeps them ready. */
export type ItemHolder = (() => void) | null;

const isLoading = (base: LootBase | null): boolean => base === null || !isLootBaseLoaded(base);

/** One base, read for everyone who holds it. While no list is open Obsidian's updates are only noted, not read out. */
class PooledBase {
  base: LootBase | null = null;
  /** The base's file changed, and it has not been read since. */
  stale = false;
  private readonly reader: LootBaseReader;
  private readonly holders = new Map<object, ItemHolder>();
  private started = false;
  private grace = 0;
  private reload = 0;

  constructor(app: App, path: string, enqueue: (start: () => Promise<void>) => void, private readonly onUnused: () => void) {
    this.reader = new LootBaseReader(app, path, (base) => {
      this.base = base;
      for (const changed of this.holders.values()) changed?.();
    }, { combined: true, enqueue });
  }

  private get isWatched(): boolean {
    return [...this.holders.values()].some((holder) => holder !== null);
  }

  hold(key: object, holder: ItemHolder): void {
    window.clearTimeout(this.grace);
    this.holders.set(key, holder);
    this.reader.setActive(this.isWatched);
    if (!this.started || (this.stale && holder !== null)) this.read();
  }

  release(key: object): void {
    if (!this.holders.delete(key)) return;
    this.reader.setActive(this.isWatched);
    if (this.holders.size === 0) this.grace = window.setTimeout(this.onUnused, POOL_GRACE_MS);
  }

  /** The base's file changed: read at once where a list shows it, soon where one is only kept ready, and not at all for nobody. */
  fileChanged(): void {
    if (this.holders.size === 0) return this.onUnused();
    if (this.isWatched) return this.read();
    this.stale = true;
    window.clearTimeout(this.reload);
    this.reload = window.setTimeout(() => this.read(), RELOAD_MS);
  }

  stop(): void {
    this.holders.clear();
    window.clearTimeout(this.grace);
    window.clearTimeout(this.reload);
    this.reader.stop();
  }

  private read(): void {
    window.clearTimeout(this.reload);
    this.started = true;
    this.stale = false;
    this.base = null;
    void this.reader.load();
  }
}

/** The tables in notes, read by one reader for everyone who holds some. */
class PooledTables {
  tables: ReadonlyMap<string, CollectionTable> = new Map();
  private reader: TableNoteReader | null = null;
  private readonly holders = new Map<object, { readonly sources: readonly RandomTableSource[]; readonly changed: ItemHolder }>();
  private held = '';
  private grace = 0;

  constructor(private readonly app: App) {}

  hold(key: object, sources: readonly RandomTableSource[], changed: ItemHolder): void {
    if (sources.length === 0) return;
    window.clearTimeout(this.grace);
    this.holders.set(key, { sources, changed });
    this.read();
  }

  release(key: object): void {
    if (!this.holders.delete(key)) return;
    if (this.holders.size > 0) this.read();
    else this.grace = window.setTimeout(() => this.stop(), POOL_GRACE_MS);
  }

  stop(): void {
    this.holders.clear();
    window.clearTimeout(this.grace);
    this.reader?.stop();
    this.reader = null;
    this.held = '';
    this.tables = new Map();
  }

  private read(): void {
    const sources = new Map([...this.holders.values()].flatMap((holder) => holder.sources).map((source) => [tableSourceKey(source), source]));
    const held = [...sources.keys()].sort().join('\n');
    if (held === this.held) return;
    this.held = held;
    this.reader ??= new TableNoteReader(this.app, (tables) => {
      this.tables = new Map(tables.map((table) => [tableSourceKey(table.source), table]));
      for (const { changed } of this.holders.values()) changed?.();
    });
    this.reader.setSources([...sources.values()]);
  }
}

/**
 * The items of loot bases and item tables, live and shared by every inventory of the app in all its windows, so
 * a list opens with them there. What nobody holds is let go after `POOL_GRACE_MS`, all of it when the plugin unloads.
 */
export class CollectionItemPool {
  private static readonly pools = new WeakMap<App, CollectionItemPool>();
  private readonly bases = new Map<string, PooledBase>();
  private readonly tables: PooledTables;
  private vault: EventRef[] = [];
  private starts: Promise<void> = Promise.resolve();

  private constructor(private readonly app: App) {
    this.tables = new PooledTables(app);
  }

  static forApp(app: App): CollectionItemPool {
    const pool = this.pools.get(app) ?? new CollectionItemPool(app);
    this.pools.set(app, pool);
    return pool;
  }

  static release(app: App): void {
    this.pools.get(app)?.stop();
    this.pools.delete(app);
  }

  /** Keeps `places` read until the answered function is called. */
  hold({ bases, tables }: ItemPlaces, holder: ItemHolder): () => void {
    const key = {};
    const held = [...new Set(bases)].map((path) => {
      const base = this.bases.get(path) ?? this.open(path);
      base.hold(key, holder);
      return base;
    });
    this.tables.hold(key, tables, holder);
    return () => {
      for (const base of held) base.release(key);
      this.tables.release(key);
    };
  }

  read({ bases, tables }: ItemPlaces): PooledItems {
    const found = bases.map((path) => this.bases.get(path));
    const isRead = (source: RandomTableSource): boolean => (this.tables.tables.get(tableSourceKey(source))?.status ?? 'loading') !== 'loading';
    return {
      bases: found.flatMap((pooled) => pooled?.base ?? []),
      tables: this.tables.tables,
      loaded: found.every((pooled) => pooled !== undefined && !pooled.stale && !isLoading(pooled.base)) && tables.every(isRead),
    };
  }

  private open(path: string): PooledBase {
    const base = new PooledBase(this.app, path, (start) => this.enqueue(start), () => this.close(path));
    this.bases.set(path, base);
    if (this.vault.length === 0) {
      const { vault } = this.app;
      const changed = (file: TAbstractFile, oldPath?: string): void => {
        this.bases.get(file.path)?.fileChanged();
        if (oldPath !== undefined) this.bases.get(oldPath)?.fileChanged();
      };
      this.vault = [vault.on('modify', changed), vault.on('create', changed), vault.on('delete', changed), vault.on('rename', changed)];
    }
    return base;
  }

  private close(path: string): void {
    this.bases.get(path)?.stop();
    this.bases.delete(path);
    if (this.bases.size === 0) this.leaveVault();
  }

  private stop(): void {
    for (const path of [...this.bases.keys()]) this.close(path);
    this.tables.stop();
  }

  private leaveVault(): void {
    for (const ref of this.vault) this.app.vault.offref(ref);
    this.vault = [];
  }

  /** Starts one query after the other with a pause between them: together they held the main thread for longer than a frame. */
  private enqueue(start: () => Promise<void>): void {
    this.starts = this.starts.then(start).then(() => new Promise((resolve) => window.setTimeout(resolve, 0)));
  }
}
