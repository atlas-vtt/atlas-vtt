import { TFile, type App } from 'obsidian';
import { baseViewNames, combinedViewsPlan, lootQueryConfig, type CombinedViewSpec } from './lootBaseQuery';
import { roleProperties, toLootItems, type LootItem, type LootQuerySnapshot } from './lootItem';
import { LootBaseQuery, lootBasesAvailable } from './lootQueryView';
import { parseNoteYaml } from '../services/noteYaml';

export interface LootBaseReaderOptions {
  /** Read every view's items through one combined query when no view limits its rows. */
  readonly combined?: boolean;
  /** Runs each query's start; callers use this to yield between starts across several bases. */
  readonly enqueue?: (start: () => Promise<void>) => void;
}

/**
 * Where a view's items stand: `loading` until Obsidian first ran its query,
 * `unavailable` when Obsidian cannot run it (Bases is off), `unreadable` when it ran
 * the query and Atlas could not read what came of it.
 */
export type LootViewStatus = 'loading' | 'ready' | 'unavailable' | 'unreadable';

/** One view of a loot base and the items it currently holds. */
export interface LootBaseView {
  /** `<base path>#<view name>`, what the loot roller stores to switch it off. */
  id: string;
  name: string;
  items: LootItem[];
  status: LootViewStatus;
}

/** A `.base` file picked as a loot source. */
export interface LootBase {
  path: string;
  name: string;
  views: LootBaseView[];
  /** The file was not found; a base that cannot be read has no views. */
  missing: boolean;
  /** The file is there and could not be read, or what it holds is no YAML; such a base has no views. */
  unreadable?: true;
}

export function lootViewId(basePath: string, viewName: string): string {
  return `${basePath}#${viewName}`;
}

/** Whether every view of the base has been read, or cannot be. */
export function isLootBaseLoaded(base: LootBase): boolean {
  return base.views.every((view) => view.status !== 'loading');
}

/** Items in any of the base's views, each once. */
export function lootBaseItemCount(base: LootBase): number {
  return new Set(base.views.flatMap((view) => view.items.map((item) => item.id))).size;
}

/** Whether Obsidian could not run some view of the base, because Bases is off. */
export function needsBases(base: LootBase): boolean {
  return base.views.some((view) => view.status === 'unavailable');
}

/** Whether the base's file, or the results of some view of it, could not be read. */
export function isLootBaseUnreadable(base: LootBase): boolean {
  return base.unreadable === true || base.views.some((view) => view.status === 'unreadable');
}

function sameItems(a: readonly LootItem[], b: readonly LootItem[]): boolean {
  return a.length === b.length && JSON.stringify(a) === JSON.stringify(b);
}

/** Rebuilds one view's snapshot from a combined scan, keeping only that view's rows, columns and roles. */
function viewSnapshotOf(snapshot: LootQuerySnapshot, [, order, formulaId]: CombinedViewSpec): LootQuerySnapshot {
  const rows = formulaId ? snapshot.entries.filter((entry) => entry.values[formulaId] === '1') : snapshot.entries;
  const present = new Set(rows.flatMap((entry) => Object.keys(entry.values)));
  const roles = Object.values(roleProperties([...order, ...(snapshot.allProperties ?? [...present]).filter((id) => present.has(id))]));
  const allowed = new Set([...order, ...roles]);
  const entries = rows.map(({ path, name, values }) => ({
    path,
    name,
    values: Object.fromEntries(Object.entries(values).filter(([id]) => allowed.has(id))),
  }));
  return { entries, order: [...order], displayNames: snapshot.displayNames };
}

/** The parsed base file, or null when it is no valid YAML. */
export function readBase(text: string, path: string): unknown {
  try {
    return parseNoteYaml(text);
  } catch (error) {
    console.warn(`[Atlas] Could not read the base ${path}:`, error);
    return null;
  }
}

/**
 * Keeps the items of every view of one base: runs each view through Obsidian
 * and reports the base whenever a view's results change. `load` again after
 * the base file itself changed. Every `load` ends with the base reported: as
 * read, as not in the vault, or as one that could not be read.
 */
export class LootBaseReader {
  private queries: LootBaseQuery[] = [];
  private active = true;
  private run = 0;
  private base: LootBase;

  constructor(
    private readonly app: App,
    private readonly path: string,
    private readonly onChange: (base: LootBase) => void,
    private readonly options?: LootBaseReaderOptions,
  ) {
    this.base = { path, name: path, views: [], missing: false };
  }

  /** Pauses snapshot extraction while idle; resuming flushes any deferred update synchronously. */
  setActive(active: boolean): void {
    this.active = active;
    for (const query of this.queries) query.setActive(active);
  }

  async load(): Promise<void> {
    this.stop();
    const run = this.run;
    const { app, path, options } = this;
    const file = app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) {
      this.publish({ path, name: this.base.name, views: [], missing: true });
      return;
    }
    let base: unknown;
    try {
      base = parseNoteYaml(await app.vault.cachedRead(file));
    } catch (error) {
      if (run === this.run) this.failed(file.basename, error);
      return;
    }
    if (run !== this.run) return;

    const names = baseViewNames(base);
    const status: LootViewStatus = lootBasesAvailable() ? 'loading' : 'unavailable';
    this.publish({
      path,
      name: file.basename,
      views: names.map((name) => ({ id: lootViewId(path, name), name, items: [], status })),
      missing: false,
    });
    if (status === 'unavailable') return;

    const runStarts = (tasks: readonly (() => Promise<void>)[]): Promise<void> => {
      if (options?.enqueue) {
        for (const task of tasks) options.enqueue(task);
        return Promise.resolve();
      }
      return Promise.all(tasks.map((task) => task())).then(() => undefined);
    };

    const runPerView = async (): Promise<void> => {
      const update = (name: string, change: Partial<LootBaseView>): void => {
        if (run !== this.run) return;
        this.publish({ ...this.base, views: this.base.views.map((view) => (view.name === name ? { ...view, ...change } : view)) });
      };
      // A view that cannot be read stops loading: the base's other views are rolled on without it
      const unreadable = (name: string, error: unknown): void => {
        // Obsidian runs the query again for every change in the vault: said once, until the view reads
        if (run !== this.run || this.base.views.find((view) => view.name === name)?.status === 'unreadable') return;
        console.warn(`[Atlas] Could not read the view ${name} of ${path}:`, error);
        update(name, { items: [], status: 'unreadable' });
      };
      const started = names.flatMap((name) => {
        const config = lootQueryConfig(base, name);
        if (!config) return [];
        const query = new LootBaseQuery(app, config, path, {
          onSnapshot: (snapshot) => {
            let items: LootItem[];
            try {
              items = toLootItems(snapshot, [file.basename, name]);
            } catch (error) {
              unreadable(name, error);
              return;
            }
            const current = this.base.views.find((view) => view.name === name);
            // Obsidian also runs the query again for vault changes that leave the view as it was.
            if (current?.status === 'ready' && sameItems(current.items, items)) return;
            update(name, { items, status: 'ready' });
          },
          onUnavailable: () => update(name, { status: 'unavailable' }),
          onUnreadable: (error) => unreadable(name, error),
        });
        query.setActive(this.active);
        return [{ name, query }];
      });
      this.queries = started.map(({ query }) => query);
      await runStarts(started.map(({ name, query }) => () => (run === this.run ? query.start().catch((error: unknown) => unreadable(name, error)) : Promise.resolve())));
    };

    const plan = options?.combined ? combinedViewsPlan(base) : null;
    if (plan) {
      const [config, specs] = plan;
      let fellBack = false;
      const fallback = (): void => {
        if (fellBack || run !== this.run) return;
        fellBack = true;
        for (const query of this.queries) query.stop();
        this.queries = [];
        void runPerView();
      };
      const query = new LootBaseQuery(app, config, path, {
        onSnapshot: (snapshot) => {
          if (run !== this.run) return;
          let views: LootBaseView[];
          try {
            views = specs.map((spec) => ({
              id: lootViewId(path, spec[0]),
              name: spec[0],
              items: toLootItems(viewSnapshotOf(snapshot, spec), [file.basename, spec[0]]),
              status: 'ready',
            }));
          } catch {
            fallback();
            return;
          }
          if (this.base.views.every((view, i) => view.status === 'ready' && sameItems(view.items, views[i]!.items))) return;
          this.publish({ ...this.base, views });
        },
        onUnavailable: fallback,
        onUnreadable: fallback,
      }, true);
      query.setActive(this.active);
      this.queries = [query];
      await runStarts([() => (run === this.run ? query.start().catch(fallback) : Promise.resolve())]);
      return;
    }

    await runPerView();
  }

  stop(): void {
    this.run++;
    for (const query of this.queries) query.stop();
    this.queries = [];
  }

  /** The file could not be read or is no YAML: the base stops loading, and is read anew when `load` is called for a change of its file. */
  private failed(name: string, error: unknown): void {
    // Deleted or moved while it was read: the base is gone, not unreadable.
    if (!(this.app.vault.getAbstractFileByPath(this.path) instanceof TFile)) {
      this.publish({ path: this.path, name, views: [], missing: true });
      return;
    }
    console.warn(`[Atlas] Could not read the base ${this.path}:`, error);
    this.publish({ path: this.path, name, views: [], missing: false, unreadable: true });
  }

  private publish(base: LootBase): void {
    this.base = base;
    this.onChange(base);
  }
}
