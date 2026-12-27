import {
  BasesView,
  Component,
  MarkdownRenderer,
  requireApiVersion,
  stringifyYaml,
  type App,
  type BasesEntry,
  type BasesPropertyId,
  type Plugin,
  type QueryController,
} from 'obsidian';
import { LOOT_QUERY_VIEW } from './lootBaseQuery';
import { isRoleProperty, roleProperties, type LootQueryEntry, type LootQuerySnapshot } from './lootItem';
import { t } from '../i18n';
import { isRecord } from '../utils/guards';

/** What a running query hears from the view Obsidian made for it. */
export interface LootQueryListener {
  onSnapshot: (snapshot: LootQuerySnapshot) => void;
  /** Obsidian made no view for the query: Bases is off, or was turned off and on since Atlas registered its view. */
  onUnavailable: () => void;
  /** Obsidian ran the view, but what it gave could not be read as rows; a later result may be. */
  onUnreadable: (error: unknown) => void;
}

interface QueryRoute {
  onSnapshot: LootQueryListener['onSnapshot'];
  onUnreadable: LootQueryListener['onUnreadable'];
  /** Called when Obsidian creates the view for the query, with a callback that flushes a deferred update. */
  onAttach: (flush: () => void) => void;
  /** False while the query is kept warm with no open consumer: updates only mark it dirty until resumed. */
  isActive: () => boolean;
  /** True for combined queries so every role-matching property is read for per-view reconstruction. */
  allRoles: boolean;
}

const HOST_ATTRIBUTE = 'data-atlas-loot-query';
/**
 * How long Obsidian may take to create the view once the code block has
 * rendered. It creates it right away while Bases is on; without Bases the
 * block stays plain code and no view ever comes.
 */
export const LOOT_VIEW_GRACE_MS = 3000;

/** Running queries by the id on their host element. */
const routes = new Map<string, QueryRoute>();
let basesAvailable = false;

/**
 * What `read` gives as text. It reads a note's value, so nothing about it is taken for granted:
 * one Obsidian cannot give, or gives as no text (tags that are no list of words), is no value.
 */
function textOf(read: () => unknown): string | undefined {
  try {
    const text = read();
    if (typeof text !== 'string') return undefined;
    const trimmed = text.trim();
    return trimmed && trimmed !== 'null' ? trimmed : undefined;
  } catch {
    return undefined;
  }
}

/** The note a row of a view's results stands for; null for a row that names none. */
function noteOf(entry: unknown): Pick<LootQueryEntry, 'path' | 'name'> | null {
  const file = isRecord(entry) ? entry.file : undefined;
  return isRecord(file) && typeof file.path === 'string' && typeof file.basename === 'string' ? { path: file.path, name: file.basename } : null;
}

/** The running query a view instance belongs to, by the host Atlas rendered it into. */
function routeOf(containerEl: HTMLElement): QueryRoute | undefined {
  const host = containerEl.closest(`[${HOST_ATTRIBUTE}]`);
  return routes.get(host?.getAttribute(HOST_ATTRIBUTE) ?? '');
}

let owner: Plugin | null = null;

/**
 * Registers Atlas's Bases view with the plugin. Bases may not be on yet when
 * Obsidian starts, so a failed attempt is retried whenever loot needs Bases
 * (`lootBasesAvailable`).
 */
export function registerLootQueryView(plugin: Plugin): void {
  owner = plugin;
  basesAvailable = false;
  tryRegister();
}

/**
 * Whether Atlas's Bases view is registered: Obsidian 1.10 or later with the
 * Bases core plugin on. Registers it now if Bases has come on since.
 */
export function lootBasesAvailable(): boolean {
  return tryRegister();
}

function tryRegister(): boolean {
  if (basesAvailable || !owner) return basesAvailable;
  // Declared behind the version check: `BasesView` is undefined before Obsidian 1.10.
  if (requireApiVersion('1.10.0')) {
    /**
     * The view Atlas renders off screen to read a base view's results. In a
     * base someone opens themselves it only explains what it is for.
     */
    class LootQueryView extends BasesView {
      type = LOOT_QUERY_VIEW;
      private readonly route: QueryRoute | undefined;
      private ran = false;
      private dirty = false;

      constructor(controller: QueryController, containerEl: HTMLElement) {
        super(controller);
        const route = routeOf(containerEl);
        this.route = route;
        route?.onAttach(() => { if (this.dirty) this.emit(); });
        if (!route) {
          containerEl.createDiv({
            cls: 'atlas-loot-query-note',
            text: t('loot.query.note'),
          });
        }
      }

      onDataUpdated(): void {
        if (!this.route) return;
        if (this.ran && !this.route.isActive()) {
          this.dirty = true;
          return;
        }
        this.emit();
      }

      private emit(): void {
        const route = this.route;
        if (!route) return;
        this.dirty = false;
        let snapshot: LootQuerySnapshot;
        try {
          snapshot = this.snapshot();
        } catch (error) {
          // One row never fails the view (`rowOf`); what fails here is the view itself
          route.onUnreadable(error);
          return;
        }
        this.ran = true;
        route.onSnapshot(snapshot);
      }

      private snapshot(): LootQuerySnapshot {
        const order = this.config.getOrder();
        const allRoles = this.route?.allRoles === true;
        // The view's columns, and the properties the roller reads by name wherever the view shows them.
        const roles = allRoles
          ? this.allProperties.filter(isRoleProperty)
          : Object.values(roleProperties([...order, ...this.allProperties]));
        const read = [...new Set([...order, ...roles])];
        const entries = this.data.data.flatMap((entry) => this.rowOf(entry, read) ?? []);
        const displayNames = Object.fromEntries(read.map((id) => [id, this.config.getDisplayName(id)]));
        return allRoles ? { entries, order, displayNames, allProperties: this.allProperties } : { entries, order, displayNames };
      }

      /** A row with the properties `read` as text; a value that cannot be read is left out, never the row. */
      private rowOf(entry: BasesEntry, read: readonly BasesPropertyId[]): LootQueryEntry | null {
        const note = noteOf(entry);
        if (!note) return null;
        const values: Record<string, string> = {};
        for (const id of read) {
          const text = textOf(() => entry.getValue(id)?.toString());
          if (text) values[id] = text;
        }
        return { ...note, values };
      }
    }

    basesAvailable = owner.registerBasesView(LOOT_QUERY_VIEW, {
      name: t('loot.query.name'),
      icon: 'coins',
      factory: (controller, containerEl) => new LootQueryView(controller, containerEl),
    });
  }
  return basesAvailable;
}

/**
 * One view of a base, run by Obsidian for Atlas: the view is rendered off
 * screen with Atlas's view type, and every result Obsidian computes for it,
 * now and after each change in the vault, is passed on.
 */
export class LootBaseQuery {
  private readonly id = crypto.randomUUID();
  private host: HTMLElement | null = null;
  private component: Component | null = null;
  private attached = false;
  private active = true;
  private flush: (() => void) | null = null;
  private graceTimer: number | null = null;

  /**
   * @param config A base config with one view of Atlas's type (`lootQueryConfig`).
   * @param sourcePath The base file, against which the query's links resolve.
   */
  constructor(
    private readonly app: App,
    private readonly config: Record<string, unknown>,
    private readonly sourcePath: string,
    private readonly listener: LootQueryListener,
    private readonly allRoles = false,
  ) {}

  /** Pauses snapshot extraction while idle; resuming flushes any update Obsidian reported in the meantime. */
  setActive(active: boolean): void {
    this.active = active;
    if (active) this.flush?.();
  }

  async start(): Promise<void> {
    this.stop();
    const { listener } = this;
    routes.set(this.id, {
      onSnapshot: listener.onSnapshot,
      onUnreadable: listener.onUnreadable,
      onAttach: (flush) => {
        this.attached = true;
        this.flush = flush;
      },
      isActive: () => this.active,
      allRoles: this.allRoles,
    });
    // In the main window, which holds the workspace: a popout may close while the query still runs.
    const host = this.app.workspace.containerEl.doc.body.createDiv({
      cls: 'atlas-loot-query-host',
      attr: { [HOST_ATTRIBUTE]: this.id, 'aria-hidden': 'true' },
    });
    const component = new Component();
    this.host = host;
    this.component = component;
    component.load();
    await MarkdownRenderer.render(this.app, `\`\`\`base\n${stringifyYaml(this.config)}\`\`\``, host, this.sourcePath, component);
    if (this.attached || this.host !== host) return;
    this.graceTimer = window.setTimeout(() => {
      this.graceTimer = null;
      if (!this.attached) listener.onUnavailable();
    }, LOOT_VIEW_GRACE_MS);
  }

  stop(): void {
    if (this.graceTimer !== null) window.clearTimeout(this.graceTimer);
    this.graceTimer = null;
    this.attached = false;
    this.flush = null;
    routes.delete(this.id);
    this.component?.unload();
    this.component = null;
    this.host?.remove();
    this.host = null;
  }
}
