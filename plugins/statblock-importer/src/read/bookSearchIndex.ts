import { SEARCH_INDEX_VERSION, type SearchIndexFiles, type StoredIndexPage, type StoredSearchIndex } from '../store/searchIndexFiles';
import { stoppedTask, type IndexedPageBatch } from '../worker/protocol';
import type { RawIndexPage } from './headingDetect';
import { probeBookSamples, streamRemainingPages, type IndexWorkerDriver } from './indexBuilder';
import type { IndexPhase, IndexProgress } from './searchModel';
import { addWords } from './searchNear';
import { buildIndexedPage, hydrateStoredPage, type IndexedPage } from './searchSnippets';
import { SEARCH_SLICE_MS, yieldMainThread } from './slicedSearch';

/**
 * Per-book background search index: loads a validated versioned index from disk when present,
 * otherwise builds it off the main thread in the PDF worker in time-bounded low-priority batches
 * that yield to page renders. Supports partial search while building, pauses when no view shows
 * the book, frees all memory on rest/dispose, and deletes its cache file when the book is forgotten.
 */

const DEFAULT_WORKER_BUDGET_MS = 16;
const NOTIFY_EVERY_MS = 60;

export type SearchIndexStore = Pick<SearchIndexFiles, 'read' | 'write' | 'remove'>;

export interface BookSearchIndexDeps {
  readonly sha256: string;
  readonly pageCount: number;
  readonly mayExtract: boolean;
  /** Reads a time-bounded slice of pages in the PDF worker's lowest-priority lane. */
  readonly indexPages: (pages: readonly number[], signal: AbortSignal, budgetMs?: number) => Promise<IndexedPageBatch>;
  /** Optional on-disk cache (`BookStore.searchIndexes`); omitted in memory-only tests. */
  readonly files?: SearchIndexStore | null;
  readonly workerBudgetMs?: number;
  readonly hydrationSliceMs?: number;
}

export class BookSearchIndex {
  private pages: (IndexedPage | null)[] = [];
  private words = new Set<string>();
  private storedPages: (StoredIndexPage | null)[] = [];
  private bodyHist = new Map<number, number>();
  private phase: IndexPhase = 'idle';
  private indexedCount = 0;
  private version = 0;
  private viewCount = 0;
  private runController: AbortController | null = null;
  private running: Promise<void> | null = null;
  private disposed = false;
  private forgotten = false;
  private lastNotify = 0;
  private progressSnapshot: IndexProgress;
  private readonly listeners = new Set<() => void>();
  private readonly workerBudgetMs: number;
  private readonly hydrationSliceMs: number;

  constructor(private readonly deps: BookSearchIndexDeps) {
    this.workerBudgetMs = deps.workerBudgetMs ?? DEFAULT_WORKER_BUDGET_MS;
    this.hydrationSliceMs = deps.hydrationSliceMs ?? SEARCH_SLICE_MS;
    if (!deps.mayExtract) this.phase = 'restricted';
    else if (deps.pageCount <= 0) this.phase = 'ready';
    this.progressSnapshot = this.makeProgress();
  }

  /** Subscribes to index phase, progress, or page-arrival updates. */
  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Current indexing progress snapshot (referentially stable until state changes). */
  readonly getProgress = (): IndexProgress => this.progressSnapshot;

  /** Monotonic counter incremented whenever indexed pages or phase change. */
  get revision(): number {
    return this.version;
  }

  /** Currently indexed pages (length `pageCount`, `null` for pages not yet indexed). */
  get indexedPages(): readonly (IndexedPage | null)[] {
    return this.pages;
  }

  /** The words of the pages indexed so far, as they are compared: what a typed word is held against before it is looked for one letter off. */
  get vocabulary(): ReadonlySet<string> {
    return this.words;
  }

  /** Called by a mounted book view: starts loading/building, and pauses unfinished work when the last view unmounts. */
  retain(): () => void {
    this.viewCount++;
    this.ensure();
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.viewCount = Math.max(0, this.viewCount - 1);
      if (this.viewCount === 0 && !this.isTerminal()) this.pause();
    };
  }

  /** Starts loading from disk or building in the PDF worker if not already running or terminal. */
  ensure(): void {
    if (this.disposed || this.running || this.isTerminal()) return;
    const controller = new AbortController();
    this.runController = controller;
    this.running = this.run(controller.signal).finally(() => {
      if (this.runController === controller) {
        this.runController = null;
        this.running = null;
      }
    });
  }

  /** Stops any in-flight build and frees all indexed pages from memory (called on `BookSession.rest`). */
  release(): void {
    this.pause();
    this.pages = [];
    this.words = new Set();
    this.storedPages = [];
    this.bodyHist.clear();
    this.indexedCount = 0;
    if (this.deps.mayExtract && this.deps.pageCount > 0) this.phase = 'idle';
    this.notify(true);
  }

  /** Stops indexing, frees memory, and prevents future work (called on `BookSession.dispose`). */
  dispose(): void {
    this.disposed = true;
    this.release();
    this.listeners.clear();
  }

  /** Stops indexing, frees memory, and removes the persisted cache file (called on `BookSession.forget`). */
  forget(): Promise<void> {
    this.forgotten = true;
    this.dispose();
    return this.deps.files?.remove(this.deps.sha256).catch(() => undefined) ?? Promise.resolve();
  }

  private isTerminal(): boolean {
    return this.phase === 'ready' || this.phase === 'scanned' || this.phase === 'restricted';
  }

  private pause(): void {
    this.runController?.abort();
    this.runController = null;
    this.running = null;
    if (this.phase === 'loading' || this.phase === 'indexing') {
      this.phase = 'idle';
      this.notify(true);
    }
  }

  private async run(signal: AbortSignal): Promise<void> {
    const { sha256, pageCount, files } = this.deps;
    // Yield one microtask so visible page renders queued in the same React commit enter the worker first.
    await Promise.resolve();
    if (signal.aborted || this.disposed) return;

    if (this.pages.length === 0) {
      this.pages = new Array<IndexedPage | null>(pageCount).fill(null);
      this.storedPages = new Array<StoredIndexPage | null>(pageCount).fill(null);
    }

    if (this.indexedCount === 0 && files) {
      this.phase = 'loading';
      this.notify(true);
      const cached = await files.read(sha256, pageCount).catch(() => null);
      if (signal.aborted || this.disposed) return;
      if (cached) {
        await this.hydrateFromDisk(cached, signal);
        return;
      }
    }

    this.phase = 'indexing';
    this.notify(true);
    try {
      await this.buildFromWorker(signal);
    } catch (error: unknown) {
      if (!signal.aborted && !stoppedTask(error)) {
        console.error('[Atlas Statblock Importer] Search indexing stopped unexpectedly', error);
      }
      if (!this.disposed && this.phase === 'indexing') {
        this.phase = 'idle';
        this.notify(true);
      }
    }
  }

  private async hydrateFromDisk(cached: StoredSearchIndex, signal: AbortSignal): Promise<void> {
    if (cached.scanned) {
      this.finishScanned(false);
      return;
    }
    let sliceStart = performance.now();
    for (let page = 0; page < cached.pages.length; page++) {
      if (performance.now() - sliceStart >= this.hydrationSliceMs) {
        await yieldMainThread();
        if (signal.aborted || this.disposed) return;
        sliceStart = performance.now();
      }
      const stored = cached.pages[page];
      if (stored) {
        const indexed = hydrateStoredPage(page, stored);
        this.pages[page] = indexed;
        addWords(indexed.folded.folded, this.words);
        this.indexedCount = page + 1;
      }
    }
    if (signal.aborted || this.disposed) return;
    this.storedPages = [];
    this.phase = 'ready';
    this.notify(true);
  }

  private async buildFromWorker(signal: AbortSignal): Promise<void> {
    const driver: IndexWorkerDriver = {
      pageCount: this.deps.pageCount,
      workerBudgetMs: this.workerBudgetMs,
      indexPages: this.deps.indexPages,
      isIndexed: (page) => this.pages[page] !== null,
      onPage: (page, raw, bookBody) => this.commitPage(page, raw, bookBody),
      onBatch: (force) => this.notify(force),
    };

    if (this.indexedCount === 0) {
      const outcome = await probeBookSamples(driver, this.bodyHist, signal);
      if (outcome === 'stopped' || this.disposed) return;
      if (outcome === 'scanned') {
        this.finishScanned(true);
        return;
      }
    }

    const done = await streamRemainingPages(driver, this.bodyHist, signal);
    if (!done || this.disposed) return;
    const completed: StoredIndexPage[] = this.storedPages.map((each) => each ?? { t: '', r: [], h: [] });
    this.storedPages = [];
    this.phase = 'ready';
    this.notify(true);
    this.persist({ version: SEARCH_INDEX_VERSION, pageCount: this.deps.pageCount, scanned: false, pages: completed });
  }

  private finishScanned(save: boolean): void {
    this.pages = [];
    this.storedPages = [];
    this.indexedCount = this.deps.pageCount;
    this.phase = 'scanned';
    this.notify(true);
    if (save) this.persist({ version: SEARCH_INDEX_VERSION, pageCount: this.deps.pageCount, scanned: true, pages: [] });
  }

  private commitPage(page: number, raw: RawIndexPage, bookBody: number): void {
    const { indexed, stored } = buildIndexedPage(page, raw, bookBody);
    if (this.pages[page] === null) this.indexedCount++;
    this.pages[page] = indexed;
    addWords(indexed.folded.folded, this.words);
    this.storedPages[page] = stored;
  }

  private persist(data: StoredSearchIndex): void {
    const { files, sha256 } = this.deps;
    if (!files || this.disposed || this.forgotten) return;
    void files.write(sha256, data, () => !this.disposed && !this.forgotten).catch((error: unknown) => {
      console.error('[Atlas Statblock Importer] The search index could not be written', error);
    });
  }

  private makeProgress(): IndexProgress {
    const total = this.deps.pageCount;
    const terminal = this.isTerminal();
    const indexed = terminal ? total : this.indexedCount;
    const share = terminal || total <= 0 ? 1 : Math.min(1, indexed / total);
    return { phase: this.phase, indexed, total, share };
  }

  private notify(force: boolean): void {
    const now = performance.now();
    if (!force && now - this.lastNotify < NOTIFY_EVERY_MS) return;
    this.lastNotify = now;
    this.version++;
    this.progressSnapshot = this.makeProgress();
    for (const listener of this.listeners) listener();
  }
}
