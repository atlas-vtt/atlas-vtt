import type { App, EventRef } from 'obsidian';
import { PRINT_MARK } from '../scanJob/noteText';
import type { FitTemplate } from '../scanJob/templateFit';
import { isRecord } from './apiShape';
import { booksOf, type AtlasBooks } from './atlasBooks';
import { sheetOf, templateListOf, tokenLibraryOf, type MountSheet, type TemplateSummary, type TokenLibrary } from './atlasLibrary';
import { assetManagerOf, viewsOf, type AtlasAssetManager, type AtlasViews } from './atlasViews';
import { gameSystemsOf, type ListGameSystems } from './gameSystems';
import { diceOf, type AtlasDice } from './atlasDice';
import { libraryMapsOf, type AtlasMaps } from './atlasMaps';
import { playerViewOf, type AtlasPlayerView } from './atlasPlayerView';
import { readVaultTemplates } from './vaultTemplates';
import { BUILD_EXTRACTS } from '../plugin/extracts';

/**
 * Atlas VTT as the importer meets it at run time, the one place that reads the API Atlas hands out
 * (`app.plugins.plugins['atlas-vtt'].api`). Atlas announces it with `atlas-vtt:api-ready` and its going with
 * `atlas-vtt:api-unload`, so the order the two plugins load in does not matter. Each part is read by its shape once,
 * as Atlas comes, and a part Atlas does not have is `null`.
 */

const ATLAS_PLUGIN_ID = 'atlas-vtt';
export const API_READY_EVENT = 'atlas-vtt:api-ready';
export const API_UNLOAD_EVENT = 'atlas-vtt:api-unload';

/** What Atlas offers the importer now. */
export interface Atlas {
  /** The statblock sheet of its note panel. */
  readonly sheet: MountSheet | null;
  /** Its collections and the tokens of its library, with the token ring. */
  readonly tokens: TokenLibrary | null;
  /** Its game systems, which a book is read for. */
  readonly systems: ListGameSystems | null;
  /** Its library's books, which the asset manager's Books tab shows. */
  readonly books: AtlasBooks | null;
  /** Its asset manager, opened on the Books tab and closed before a panel shows. */
  readonly assetManager: AtlasAssetManager | null;
  /** Its views, over which the importer lays its panels. */
  readonly views: AtlasViews | null;
  /** Its player view, which the reader shows a piece of a page on. */
  readonly playerView: AtlasPlayerView | null;
  /** Its library maps, which the reader creates maps and scenes through. */
  readonly libraryMaps: AtlasMaps | null;
  /** Its dice roller, which the reader rolls dice expressions from the text with. */
  readonly dice: AtlasDice | null;
  /** It sends no player the picture of a printed page in a note, however marked (`PRINT_MARK`); absent where it would. */
  readonly keepsPrints?: true;
}

/** Where the importer finds Atlas as it is now, hears when it comes or goes, and gets the statblock templates. */
export interface AtlasSource {
  /** `null` while Atlas is away. */
  readonly getSnapshot: () => Atlas | null;
  readonly subscribe: (listener: () => void) => () => void;
  readonly templates: () => Promise<readonly FitTemplate[]>;
}

/**
 * The API version the importer is built against, the oldest it takes. Later ones only add to it up to the end of major 1,
 * so an Atlas updated before the importer keeps it working; a part one changed all the same is `null` by its shape.
 */
export const API_VERSION = { major: 0, minor: 3 } as const;
const LAST_MAJOR = 1;

/** Why the importer cannot do its work in Atlas: none installed or enabled, one older than it needs, or one newer than it knows. */
export type AtlasAbsence = 'missing' | 'older' | 'newer';

const isVersionPart = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;

function versionFits(value: unknown): boolean {
  if (!isRecord(value) || !isVersionPart(value.major) || !isVersionPart(value.minor)) return false;
  return value.major === API_VERSION.major ? value.minor >= API_VERSION.minor : value.major > API_VERSION.major && value.major <= LAST_MAJOR;
}

/** Why `api`, as an Atlas plugin hands it out, is none the importer can use; an API it cannot read is an old one. */
function absenceOf(api: unknown): AtlasAbsence {
  const version: unknown = isRecord(api) ? api.apiVersion : undefined;
  if (!isRecord(version) || !isVersionPart(version.major) || !isVersionPart(version.minor)) return 'older';
  const newer = version.major !== API_VERSION.major ? version.major > API_VERSION.major : version.minor > API_VERSION.minor;
  return newer ? 'newer' : 'older';
}

/** What Atlas offers, read from its API: the parts, and its template list, which only `templates` reads. */
interface Offer {
  readonly atlas: Atlas;
  readonly listTemplates: (() => readonly TemplateSummary[]) | null;
}

/** Whether Atlas keeps pictures marked `PRINT_MARK` from players: one that does not say so sends them. */
function keepsPrints({ notes }: Readonly<Record<string, unknown>>): boolean {
  return isRecord(notes) && Array.isArray(notes.keptFromPlayers) && notes.keptFromPlayers.includes(PRINT_MARK);
}

function offerOf(api: unknown): Offer | null {
  if (!isRecord(api) || !versionFits(api.apiVersion)) return null;
  const atlas: Atlas = { sheet: sheetOf(api), tokens: tokenLibraryOf(api), systems: gameSystemsOf(api), books: booksOf(api), assetManager: assetManagerOf(api), views: viewsOf(api), playerView: playerViewOf(api), libraryMaps: libraryMapsOf(api), dice: diceOf(api), ...(keepsPrints(api) ? { keepsPrints: true } : {}) };
  const listTemplates = templateListOf(api);
  return listTemplates || Object.values(atlas).some((part) => part !== null) ? { atlas, listTemplates } : null;
}

/**
 * The templates a book is fitted to and offers: Atlas's list where Atlas gives one, in its order and under its names,
 * each with its content as the vault read has it, then the vault's templates Atlas does not list yet (its library lists
 * only built-ins until it has read the vault). A template Atlas lists that the vault read lacks is left out, since
 * nothing could be fitted to it. Without Atlas's list, the vault read. Pure.
 */
export function usableTemplates(listed: readonly TemplateSummary[] | null, read: readonly FitTemplate[]): FitTemplate[] {
  if (!listed) return [...read];
  const byId = new Map(read.map((template) => [template.id, template]));
  const ordered = listed.flatMap((summary) => {
    const own = byId.get(summary.id);
    return own ? [{ ...own, name: summary.name }] : [];
  });
  const named = new Set(ordered.map((template) => template.id));
  return [...ordered, ...read.filter((template) => !named.has(template.id))];
}

/** Atlas's plugin while it is enabled, unchecked. Obsidian's plugin registry is undocumented, so it is read through guards. */
function atlasPluginOf(app: App): unknown {
  const registry: unknown = Reflect.get(app, 'plugins');
  const plugins = isRecord(registry) ? registry.plugins : undefined;
  return isRecord(plugins) ? plugins[ATLAS_PLUGIN_ID] : undefined;
}

/** The API object Atlas hands out, unchecked; `undefined` while Atlas is off or away. */
export function atlasApiOf(app: App): unknown {
  const atlas = atlasPluginOf(app);
  return isRecord(atlas) ? atlas.api : undefined;
}

/** Follows Atlas across its loads and unloads: read once the workspace is ready, then on every announcement. */
export class AtlasWatch implements AtlasSource {
  /** The API object the offer was read from: Atlas announces on its layout ready the object the importer may have read on its own. */
  private api: unknown = undefined;
  private current: Offer | null = null;
  private readonly listeners = new Set<() => void>();
  private refs: EventRef[] = [];

  constructor(private readonly app: App) {}

  getSnapshot = (): Atlas | null => this.current?.atlas ?? null;

  /** Why Atlas as it is now lacks what the importer asked of it: all of it, or the one part. */
  absence(): AtlasAbsence {
    if (this.api !== undefined) return absenceOf(this.api);
    return atlasPluginOf(this.app) === undefined ? 'missing' : 'older';
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** None in a build that extracts no statblocks, which reads no template. */
  templates = async (): Promise<readonly FitTemplate[]> => {
    if (!BUILD_EXTRACTS) return [];
    const read = await readVaultTemplates(this.app);
    return usableTemplates(this.listedTemplates(), read);
  };

  start(): void {
    const { workspace } = this.app;
    this.refs = [
      // The announcement says Atlas's API changed; the API is the one its plugin hands out now. One Atlas announced and
      // unloaded before the importer heard it hands out none, and its announced object only answers that it unloaded.
      workspace.on(API_READY_EVENT, () => this.read(atlasApiOf(this.app))),
      workspace.on(API_UNLOAD_EVENT, () => this.read(undefined)),
    ];
    this.read(atlasApiOf(this.app));
  }

  stop(): void {
    for (const ref of this.refs) this.app.workspace.offref(ref);
    this.refs = [];
    this.listeners.clear();
  }

  private listedTemplates(): readonly TemplateSummary[] | null {
    const list = this.current?.listTemplates;
    if (!list) return null;
    try {
      return list();
    } catch (error: unknown) {
      console.error('[Atlas Books] Atlas could not list its templates', error);
      return null;
    }
  }

  private read(api: unknown): void {
    if (api !== undefined && api === this.api) return;
    this.api = api;
    const next = offerOf(api);
    if (next === null && this.current === null) return;
    this.current = next;
    for (const listener of this.listeners) listener();
  }
}
