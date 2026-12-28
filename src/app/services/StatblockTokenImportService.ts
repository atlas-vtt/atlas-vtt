import { withStatblockImportLock } from './statblockImportLock';
import { TFile, normalizePath, type App } from 'obsidian';
import { AssetService, type TokenAsset } from './AssetService';
import { AssetRegistrationUncertainError } from './assetRegistrationRecovery';
import { t } from '../i18n';
import {
  allLayouts,
  defaultLayout,
  getFantasyStatblocksApi,
  type FantasyStatblocksApi,
  type FantasyStatblocksCreature,
} from './FantasyStatblocksService';
import {
  candidateFromParsed,
  parseStatblockNote,
  requireResolvedBestiary,
  statblockImportCandidate,
  statblockLookup,
  type NativeTemplateRead,
  type ParsedStatblockNote,
  type StatblockImportCandidate,
  type StatblockLookup,
} from './statblockImportCandidates';
import { cachedFrontmatter, type FrontmatterRecord } from '../statblocks/notes/statblockSource';
import { TemplateLibrary } from '../statblocks/library/TemplateLibrary';
import type { StatblockLayout } from '../react/components/statblock/statblockTypes';
import { saveConvertedToken } from './convertedToken';
import { vaultImageFile } from '../packages/components/asset-manager/token-creator/vaultImageFile';
import type { ProcessedImage } from '../imageProcessing/imageProcessing';
import { convertTokenArt } from '../packages/components/asset-manager/token-creator/tokenImages';
import { workSlices } from '../utils/workSlices';
import { REFRESH_ASSETS } from './assetEvents';

interface BestiarySnapshot {
  api: FantasyStatblocksApi | null;
  creatures: readonly FantasyStatblocksCreature[];
  layouts: readonly StatblockLayout[] | null;
  defaultLayout: StatblockLayout | null;
}

interface CachedNoteEntry {
  mtime: number;
  size: number;
  frontmatter: FrontmatterRecord | undefined;
  templateRead?: NativeTemplateRead;
  bestiaryCreature?: FantasyStatblocksCreature;
  usesFantasy: boolean;
  parsed: ParsedStatblockNote | null;
}

interface AppScanCache {
  bestiary: BestiarySnapshot | null;
  /** Keyed by normalized markdown path; pruned to the vault's current markdown files after each completed scan. */
  notes: Map<string, CachedNoteEntry>;
}

/** Notes checked concurrently during a scan so cold disk reads overlap without starving the main thread. */
const SCAN_CONCURRENCY = 8;

const scanCaches = new WeakMap<App, AppScanCache>();

function scanCacheFor(app: App): AppScanCache {
  let cache = scanCaches.get(app);
  if (!cache) {
    cache = { bestiary: null, notes: new Map() };
    scanCaches.set(app, cache);
  }
  return cache;
}

/** Drops cached note parses for `app` so the next scan reads every markdown note from scratch. */
export function clearStatblockScanCache(app: App): void {
  scanCaches.delete(app);
}

function sameBestiarySnapshot(a: BestiarySnapshot | null, b: BestiarySnapshot): boolean {
  if (!a || a.api !== b.api || a.defaultLayout !== b.defaultLayout) return false;
  if (a.creatures.length !== b.creatures.length) return false;
  for (let i = 0; i < a.creatures.length; i++) if (a.creatures[i] !== b.creatures[i]) return false;
  if (a.layouts === b.layouts) return true;
  if (!a.layouts || !b.layouts || a.layouts.length !== b.layouts.length) return false;
  for (let i = 0; i < a.layouts.length; i++) if (a.layouts[i] !== b.layouts[i]) return false;
  return true;
}

function cacheEntryValid(app: App, file: TFile, entry: CachedNoteEntry, bestiaryCreature: FantasyStatblocksCreature | undefined): boolean {
  if (file.stat.mtime <= 0 || entry.mtime !== file.stat.mtime || entry.size !== file.stat.size) return false;
  if (entry.frontmatter !== cachedFrontmatter(app, file)) return false;
  if (entry.bestiaryCreature !== bestiaryCreature) return false;
  if (entry.templateRead && TemplateLibrary.forApp(app).get(entry.templateRead.id) !== entry.templateRead.template) return false;
  return true;
}

export interface StatblockImportItem {
  path: string;
  name: string;
  status: 'created' | 'skipped' | 'failed';
  message: string;
  asset?: TokenAsset;
  uncertain?: boolean;
}
export interface StatblockImportResult {
  items: StatblockImportItem[];
  cancelled: boolean;
  uncertain: boolean;
}
/** A note whose artwork is converting while earlier notes are registered. */
interface ConvertingImport {
  path: string;
  name: string;
  showRing: boolean;
  size?: number;
  converted: Promise<ProcessedImage>;
}
type PlannedImport = ConvertingImport | { item: StatblockImportItem };

export interface StatblockImportOptions {
  signal?: AbortSignal;
  /** Whether a note's token wears a ring; one not named shows its whole art without one. */
  ringByPath?: Readonly<Record<string, boolean>>;
  onProgress?: (completed: number, total: number) => void;
}

/** A user-triggered local import. No network requests or changes to source notes; artwork is converted like the token creator's. */
export class StatblockTokenImportService {
  constructor(private readonly app: App, private readonly assets = AssetService.getInstance(app)) {}

  /** Every note that defines a statblock, with its import status for `collection`; `onProgress` counts the notes checked. */
  async scan(signal?: AbortSignal, onProgress?: (done: number, total: number) => void, collection?: string): Promise<StatblockImportCandidate[]> {
    const bestiary = requireResolvedBestiary();
    const [tokens, collections] = await Promise.all([this.assets.getTokenAssets(), this.assets.getCollections()]);
    const destination = collection !== undefined
      ? (collections.find((entry) => entry.id.toLowerCase() === collection.toLowerCase()) ?? collections.find((entry) => entry.name === collection))?.id ?? collection
      : undefined;
    const lookup = statblockLookup(tokens, bestiary, { ...(destination !== undefined && { collection: destination }), collections });
    const cache = scanCacheFor(this.app);
    const snapshot: BestiarySnapshot = {
      api: getFantasyStatblocksApi(),
      creatures: bestiary,
      layouts: allLayouts(this.app),
      defaultLayout: defaultLayout(this.app),
    };
    if (!sameBestiarySnapshot(cache.bestiary, snapshot)) {
      for (const [cachedPath, entry] of cache.notes) {
        if (entry.usesFantasy) cache.notes.delete(cachedPath);
      }
      cache.bestiary = snapshot;
    }
    const candidates: StatblockImportCandidate[] = [];
    const files = this.app.vault.getMarkdownFiles();
    const seen = new Set<string>();
    const slice = workSlices();
    let yielding: Promise<void> | null = null;
    const pause = (): Promise<void> | undefined => {
      if (yielding) return yielding;
      const turn = slice();
      if (!turn) return undefined;
      yielding = turn.finally(() => { yielding = null; });
      return yielding;
    };
    let nextIndex = 0;
    let done = 0;
    const scanWorker = async (): Promise<void> => {
      for (;;) {
        await pause();
        if (signal?.aborted) return;
        const index = nextIndex++;
        if (index >= files.length) return;
        const file = files[index]!;
        const path = normalizePath(file.path);
        seen.add(path);
        const bestiaryCreature = lookup.creatures.get(path);
        const cached = cache.notes.get(path);
        if (cached && cacheEntryValid(this.app, file, cached, bestiaryCreature)) {
          if (cached.parsed) candidates.push(candidateFromParsed(this.app, cached.parsed, lookup));
          onProgress?.(++done, files.length);
          continue;
        }
        try {
          const read = await parseStatblockNote(this.app, file, lookup);
          if (file.stat.mtime > 0) {
            cache.notes.set(path, {
              mtime: file.stat.mtime,
              size: file.stat.size,
              frontmatter: cachedFrontmatter(this.app, file),
              ...(read.templateRead && { templateRead: read.templateRead }),
              ...(bestiaryCreature && { bestiaryCreature }),
              usesFantasy: read.usesFantasy,
              parsed: read.parsed,
            });
          }
          if (read.parsed) candidates.push(candidateFromParsed(this.app, read.parsed, lookup));
        } catch {
          // Only report recognized notes; unrelated unreadable files are not import candidates.
          if (lookup.creatures.has(path)) {
            candidates.push({ path, name: file.basename, status: 'conflict', detail: t('sbToken.readFailed') });
          }
        }
        onProgress?.(++done, files.length);
      }
    };
    await Promise.all(Array.from({ length: Math.min(SCAN_CONCURRENCY, files.length) }, scanWorker));
    if (!signal?.aborted) {
      for (const path of cache.notes.keys()) {
        if (!seen.has(path)) cache.notes.delete(path);
      }
    }
    return candidates.sort((a, b) => a.name.localeCompare(b.name) || a.path.localeCompare(b.path));
  }

  async import(paths: readonly string[], collection: string, options: StatblockImportOptions = {}): Promise<StatblockImportResult> {
    return withStatblockImportLock(this.app, () => this.importPaths(paths, collection, options));
  }

  /**
   * Checks every note first and starts converting all their images at once;
   * the image workers bound how many run together. Tokens are then registered
   * in order as their images finish.
   */
  private async importPaths(paths: readonly string[], collection: string, options: StatblockImportOptions): Promise<StatblockImportResult> {
    const result: StatblockImportResult = { items: [], cancelled: false, uncertain: false };
    const conversion = new AbortController();
    const stopConversion = (): void => conversion.abort();
    options.signal?.addEventListener('abort', stopConversion, { once: true });
    try {
      const bestiary = requireResolvedBestiary();
      const collections = await this.assets.getCollections();
      if (!collections.some(c => c.id === collection)) throw new Error('The destination collection no longer exists. Choose another collection.');
      const lookup = statblockLookup(await this.assets.getTokenAssets(), bestiary, { collection, collections });
      const planned: PlannedImport[] = [];
      for (const path of new Set(paths.map(path => normalizePath(path)))) {
        planned.push(await this.plan(path, lookup, options.ringByPath?.[path] ?? false, conversion.signal));
      }
      for (const entry of planned) {
        if (options.signal?.aborted) break;
        const item = 'item' in entry ? entry.item : await this.register(entry, collection);
        result.items.push(item);
        options.onProgress?.(result.items.length, planned.length);
        if (item.uncertain) { result.uncertain = true; break; }
      }
      result.cancelled = Boolean(options.signal?.aborted);
      return result;
    } finally {
      options.signal?.removeEventListener('abort', stopConversion);
      conversion.abort();
      if (result.items.some(item => item.status === 'created')) this.app.workspace.trigger(REFRESH_ASSETS);
    }
  }

  /** Revalidates a note and starts converting its artwork, or returns the item that explains why it cannot be imported. */
  private async plan(path: string, lookup: StatblockLookup, showRing: boolean, signal: AbortSignal): Promise<PlannedImport> {
    let name = path.split('/').pop()?.replace(/\.md$/, '') ?? path;
    try {
      const file = this.app.vault.getAbstractFileByPath(path);
      if (!(file instanceof TFile)) return { item: { path, name, status: 'skipped', message: t('sbToken.noteGone') } };
      const row = await statblockImportCandidate(this.app, file, lookup);
      if (!row || row.status !== 'ready' || !row.imagePath) return { item: { path, name: row?.name ?? name, status: 'skipped', message: row?.detail ?? t('sbToken.unrecognized') } };
      name = row.name;
      const image = this.app.vault.getAbstractFileByPath(row.imagePath);
      if (!(image instanceof TFile)) return { item: { path, name, status: 'skipped', message: t('sbToken.imageGone') } };
      const converted = convertTokenArt(await vaultImageFile(this.app, image), showRing, signal);
      // Failures surface when the note is registered; notes never reached must not raise unhandled rejections.
      converted.catch(() => undefined);
      return { path, name, showRing, converted, ...(row.size !== undefined && { size: row.size }) };
    } catch (error) {
      return { item: { path, name, status: 'failed', message: error instanceof Error ? error.message : t('sbToken.failed') } };
    }
  }

  private async register(entry: ConvertingImport, collection: string): Promise<StatblockImportItem> {
    const { path, name, showRing, size } = entry;
    try {
      const asset = await saveConvertedToken(this.app, this.assets, {
        name, statblockPath: path, showRing, tags: [], collection, ...(size !== undefined && { size }),
      }, await entry.converted);
      return { path, name, status: 'created', message: t('sbToken.created'), asset };
    } catch (error) {
      if (error instanceof AssetRegistrationUncertainError) return { path, name, status: 'failed', message: error.message, uncertain: true };
      return { path, name, status: 'failed', message: error instanceof Error ? error.message : t('sbToken.failed') };
    }
  }
}
