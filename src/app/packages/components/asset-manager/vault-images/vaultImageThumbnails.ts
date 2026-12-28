import type { App, TFile } from 'obsidian';
import { headerOf, imageMimeType } from '../../../../imageProcessing/imageDimensions';
import { renderThumbnail } from '../../../../imageProcessing/imageProcessing';
import { onImageProcessingDispose } from '../../../../imageProcessing/imageProcessingDispose';
import { imageWorkerCount } from '../../../../platform/deviceBudgets';
import { deviceProfile } from '../../../../platform/deviceProfile';
import { VaultImageThumbnailCache, type ThumbnailCacheLimits } from './vaultImageThumbnailCache';

/** Sharp in a card of the grid (~100–180px wide) at 1×, scaled up with display density to 384px at 2×. */
const BASE_THUMBNAIL_SIZE = 192;
const MAX_THUMBNAIL_SIZE = 384;
const THUMBNAIL_QUALITY = 0.8;
/** Files above this size still abort mid-worker on unmount so a huge map cannot stall a jump. */
const ABORT_RUNNING_BYTES = 50 * 1024 * 1024;
/** Avoid stacking multiple huge file reads at once; smaller files fill the other read slots meanwhile. */
const LARGE_READ_BYTES = 8 * 1024 * 1024;

export interface VaultThumbnailLoadOptions {
  /** Priority rank: 0 is in view, higher numbers are further into overscan. */
  rank?: number | undefined;
}

interface Waiter {
  rank: number;
  resolve: (url: string | null) => void;
  cleanup: () => void;
}

interface ThumbnailTask {
  key: string;
  file: TFile;
  size: number;
  rank: number;
  batch: number;
  stage: 'queued' | 'reading' | 'ready' | 'rendering' | 'done';
  bytes: ArrayBuffer | null;
  abort: AbortController;
  waiters: Set<Waiter>;
}

function thumbnailSize(): number {
  const dpr = typeof window !== 'undefined' && Number.isFinite(window.devicePixelRatio) ? window.devicePixelRatio : 1;
  return Math.min(MAX_THUMBNAIL_SIZE, Math.max(BASE_THUMBNAIL_SIZE, Math.ceil(BASE_THUMBNAIL_SIZE * dpr)));
}

function cacheKey(file: TFile, size: number): string {
  return `${file.path}|${file.stat.mtime}|${file.stat.size}|${size}`;
}

/** Lower rank (in view first), then newer batch, then largest file first (LPT) so slow decodes start at t=0. */
function takeBest(tasks: ThumbnailTask[], maxSize = Infinity): ThumbnailTask | undefined {
  let best = -1;
  for (let i = 0; i < tasks.length; i++) {
    const a = tasks[i]!;
    if (a.file.stat.size > maxSize) continue;
    if (best < 0) { best = i; continue; }
    const b = tasks[best]!;
    const cmp = a.rank !== b.rank ? a.rank - b.rank
      : a.batch !== b.batch ? b.batch - a.batch
        : b.file.stat.size - a.file.stat.size;
    if (cmp < 0) best = i;
  }
  return best >= 0 ? tasks.splice(best, 1)[0] : undefined;
}

function thumbnailSource(file: TFile, bytes: ArrayBuffer): Blob | ArrayBuffer {
  const isSvg = file.extension.toLowerCase() === 'svg';
  return !isSvg && headerOf(new DataView(bytes)) !== null ? bytes : new Blob([bytes], isSvg ? { type: 'image/svg+xml' } : {});
}

/** Shared bounded cache and prioritized, pipelined queue for one Obsidian `App`. */
class VaultThumbnailStore {
  readonly cache: VaultImageThumbnailCache;
  private readonly inFlight = new Map<string, ThumbnailTask>();
  private readonly queued: ThumbnailTask[] = [];
  private readonly ready: ThumbnailTask[] = [];
  private readingCount = 0;
  private readingBytes = 0;
  private renderingCount = 0;
  private batch = 0;
  private pumpScheduled = false;
  private generation = 0;

  constructor(private readonly app: App, limits?: ThumbnailCacheLimits) {
    this.cache = new VaultImageThumbnailCache(limits);
  }

  peek(file: TFile, size: number): string | null | undefined {
    return this.cache.get(cacheKey(file, size));
  }

  load(file: TFile, size: number, rank: number, signals: readonly AbortSignal[]): Promise<string | null> {
    if (signals.some((signal) => signal.aborted)) return Promise.resolve(null);
    const key = cacheKey(file, size);
    const cached = this.cache.get(key);
    if (cached !== undefined) return Promise.resolve(cached);

    return new Promise<string | null>((resolve) => {
      let task = this.inFlight.get(key);
      if (!task) {
        task = { key, file, size, rank, batch: this.batch, stage: 'queued', bytes: null, abort: new AbortController(), waiters: new Set() };
        this.inFlight.set(key, task);
        this.queued.push(task);
      } else if (rank < task.rank) {
        task.rank = rank;
        task.batch = this.batch;
      }

      const currentTask = task;
      const onAbort = (): void => { this.cancelWaiter(currentTask, waiter); };
      const waiter: Waiter = {
        rank,
        resolve,
        cleanup: () => { for (const signal of signals) signal.removeEventListener('abort', onAbort); },
      };
      currentTask.waiters.add(waiter);
      for (const signal of signals) signal.addEventListener('abort', onAbort, { once: true });
      this.schedulePump();
    });
  }

  reprioritize(file: TFile, size: number, rank: number): void {
    const task = this.inFlight.get(cacheKey(file, size));
    if (!task || task.rank === rank) return;
    task.rank = rank;
    if (rank === 0) task.batch = this.batch;
    if (task.stage === 'queued' || task.stage === 'ready') this.schedulePump();
  }

  /** Aborts every pending and active task and revokes every cached thumbnail URL. */
  clear(): void {
    this.generation += 1;
    for (const task of this.inFlight.values()) {
      task.abort.abort();
      task.bytes = null;
      this.resolveTask(task, null);
    }
    this.inFlight.clear();
    this.queued.length = 0;
    this.ready.length = 0;
    this.cache.clear();
  }

  private cancelWaiter(task: ThumbnailTask, waiter: Waiter): void {
    if (!task.waiters.delete(waiter)) return;
    waiter.cleanup();
    waiter.resolve(null);
    if (task.waiters.size > 0) {
      let bestRank = Infinity;
      for (const remaining of task.waiters) if (remaining.rank < bestRank) bestRank = remaining.rank;
      task.rank = bestRank;
      return;
    }
    // Keep warm workers alive for small thumbnails already mid-decode: respawning a worker takes longer than finishing.
    if (task.stage === 'rendering' && task.file.stat.size < ABORT_RUNNING_BYTES) return;
    task.abort.abort();
    this.inFlight.delete(task.key);
    if (task.stage === 'queued') {
      const index = this.queued.indexOf(task);
      if (index >= 0) this.queued.splice(index, 1);
    } else if (task.stage === 'ready') {
      const index = this.ready.indexOf(task);
      if (index >= 0) this.ready.splice(index, 1);
      task.bytes = null;
      this.schedulePump();
    }
    task.stage = 'done';
  }

  /** Defers pumping by one microtask so every card mounted in a React commit registers its priority first. */
  private schedulePump(): void {
    if (this.pumpScheduled) return;
    this.pumpScheduled = true;
    queueMicrotask(() => {
      this.pumpScheduled = false;
      this.batch += 1;
      this.pump();
    });
  }

  private pump(): void {
    const { budgets, memoryClass } = deviceProfile();
    const maxWorkers = imageWorkerCount(budgets, navigator.hardwareConcurrency || 2);
    // Cap simultaneous vault reads to keep memory bounded while overlapping I/O with worker decodes.
    const maxReads = memoryClass === 'mobile' ? 1 : 3;
    const maxPipeline = memoryClass === 'mobile' ? maxWorkers : maxWorkers + 4;

    while (this.renderingCount < maxWorkers && this.ready.length > 0) {
      const task = takeBest(this.ready);
      if (task) this.startRender(task);
    }
    while (this.readingCount < maxReads && this.readingCount + this.ready.length + this.renderingCount < maxPipeline && this.queued.length > 0) {
      const cap = this.readingBytes >= LARGE_READ_BYTES ? LARGE_READ_BYTES : Infinity;
      const task = takeBest(this.queued, cap);
      if (!task) break;
      this.startRead(task);
    }
  }

  private startRead(task: ThumbnailTask): void {
    task.stage = 'reading';
    this.readingCount += 1;
    this.readingBytes += task.file.stat.size;
    void this.app.vault.readBinary(task.file).then(
      (bytes) => {
        this.readingCount -= 1;
        this.readingBytes -= task.file.stat.size;
        if (!task.abort.signal.aborted) { task.bytes = bytes; task.stage = 'ready'; this.ready.push(task); }
        this.pump();
      },
      () => { this.readingCount -= 1; this.readingBytes -= task.file.stat.size; this.failTask(task, this.generation); this.pump(); },
    );
  }

  private startRender(task: ThumbnailTask): void {
    const bytes = task.bytes;
    task.bytes = null;
    if (!bytes || task.abort.signal.aborted) return;
    const generation = this.generation;
    task.stage = 'rendering';
    this.renderingCount += 1;
    void renderThumbnail(thumbnailSource(task.file, bytes), { size: task.size, quality: THUMBNAIL_QUALITY }, { signal: task.abort.signal, background: true }).then(
      (thumbnail) => {
        this.renderingCount -= 1;
        this.inFlight.delete(task.key);
        if (!task.abort.signal.aborted && generation === this.generation) {
          const url = URL.createObjectURL(new Blob([thumbnail], { type: imageMimeType(thumbnail) }));
          this.cache.set(task.key, url, thumbnail.byteLength);
          this.resolveTask(task, url);
        }
        this.pump();
      },
      () => { this.renderingCount -= 1; this.failTask(task, generation); this.pump(); },
    );
  }

  private failTask(task: ThumbnailTask, generation: number): void {
    this.inFlight.delete(task.key);
    if (task.abort.signal.aborted || generation !== this.generation) return;
    this.cache.set(task.key, null, 0);
    this.resolveTask(task, null);
  }

  private resolveTask(task: ThumbnailTask, url: string | null): void {
    task.stage = 'done';
    for (const waiter of task.waiters) { waiter.cleanup(); waiter.resolve(url); }
    task.waiters.clear();
  }
}

let storesByApp = new WeakMap<App, VaultThumbnailStore>();
const liveStores = new Set<VaultThumbnailStore>();

function storeFor(app: App): VaultThumbnailStore {
  let store = storesByApp.get(app);
  if (!store) { store = new VaultThumbnailStore(app); storesByApp.set(app, store); liveStores.add(store); }
  return store;
}

/** Revokes every cached vault image thumbnail across all vaults; called at plugin unload. */
export function clearVaultImageThumbnails(): void {
  for (const store of liveStores) store.clear();
  liveStores.clear();
  storesByApp = new WeakMap();
}

onImageProcessingDispose(clearVaultImageThumbnails);

/**
 * Small thumbnails of vault images, made in the image workers on demand and kept
 * in a bounded LRU cache across reopenings until plugin unload. Pending requests
 * are prioritized (in-view first, largest files first) and cancelled when aborted
 * if no other caller still waits for them.
 */
export class VaultImageThumbnails {
  private readonly controller = new AbortController();
  private readonly store: VaultThumbnailStore;

  constructor(app: App, limits?: ThumbnailCacheLimits) {
    this.store = limits ? new VaultThumbnailStore(app, limits) : storeFor(app);
  }

  peek(file: TFile): string | null | undefined { return this.store.peek(file, thumbnailSize()); }

  /** The thumbnail's URL, or null when cancelled or when the image cannot be read. */
  load(file: TFile, signal?: AbortSignal, options?: VaultThumbnailLoadOptions): Promise<string | null> {
    return this.store.load(file, thumbnailSize(), options?.rank ?? 0, signal ? [this.controller.signal, signal] : [this.controller.signal]);
  }

  reprioritize(file: TFile, rank: number): void { this.store.reprioritize(file, thumbnailSize(), rank); }

  /** Cancels pending work started by this instance; completed thumbnails remain in the bounded cache. */
  dispose(): void { this.controller.abort(); }
}
