import type { App, TFile } from 'obsidian';
import { imageMimeType } from '../../../../imageProcessing/imageDimensions';
import { renderThumbnail } from '../../../../imageProcessing/imageProcessing';
import { imageWorkerCount } from '../../../../platform/deviceBudgets';
import { deviceProfile } from '../../../../platform/deviceProfile';
import { VaultImageThumbnailCache, type ThumbnailCacheLimits } from './vaultImageThumbnailCache';

const THUMBNAIL_QUALITY = 0.8;
/** Files above this size still abort mid-worker on unmount so a huge map cannot stall a jump. */
const ABORT_RUNNING_BYTES = 50 * 1024 * 1024;
/** Avoid stacking multiple huge file reads at once; smaller files fill the other read slots meanwhile. */
const LARGE_READ_BYTES = 8 * 1024 * 1024;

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

/** Shared bounded cache and prioritized, pipelined queue for one Obsidian `App`. */
export class VaultThumbnailStore {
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

  /** Keeps the thumbnail of `file` while something shows it, made already or not; returns what ends that. */
  hold(file: TFile, size: number): () => void {
    return this.cache.hold(cacheKey(file, size));
  }

  peek(file: TFile, size: number): string | undefined {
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

  /** Brings a thumbnail being waited for forward; never back, since another row may wait for the same one. */
  reprioritize(file: TFile, size: number, rank: number): void {
    const task = this.inFlight.get(cacheKey(file, size));
    if (!task || rank >= task.rank) return;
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
    this.leave(task);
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
    // As it is now: a sync tool may write the file anew while it is read.
    const size = task.file.stat.size;
    task.stage = 'reading';
    this.readingCount += 1;
    this.readingBytes += size;
    void this.app.vault.readBinary(task.file).then(
      (bytes) => {
        this.readingCount -= 1;
        this.readingBytes -= size;
        if (!task.abort.signal.aborted) { task.bytes = bytes; task.stage = 'ready'; this.ready.push(task); }
        this.pump();
      },
      () => { this.readingCount -= 1; this.readingBytes -= size; this.failTask(task, this.generation); this.pump(); },
    );
  }

  private startRender(task: ThumbnailTask): void {
    const bytes = task.bytes;
    task.bytes = null;
    if (!bytes || task.abort.signal.aborted) return;
    const generation = this.generation;
    // Rasterized on the main thread by an image element, which knows an SVG by its type alone.
    const isSvg = task.file.extension.toLowerCase() === 'svg';
    task.stage = 'rendering';
    this.renderingCount += 1;
    void renderThumbnail(new Blob([bytes], isSvg ? { type: 'image/svg+xml' } : {}), { size: task.size, quality: THUMBNAIL_QUALITY }, { signal: task.abort.signal, background: true }).then(
      (thumbnail) => {
        this.renderingCount -= 1;
        this.leave(task);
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

  /** Ends `task`'s turn under its key, which a newer request may hold by now. */
  private leave(task: ThumbnailTask): void {
    if (this.inFlight.get(task.key) === task) this.inFlight.delete(task.key);
  }

  /** Not remembered: a file a sync tool had not finished shows the next time it is asked for. */
  private failTask(task: ThumbnailTask, generation: number): void {
    this.leave(task);
    if (task.abort.signal.aborted || generation !== this.generation) return;
    this.resolveTask(task, null);
  }

  private resolveTask(task: ThumbnailTask, url: string | null): void {
    task.stage = 'done';
    for (const waiter of task.waiters) { waiter.cleanup(); waiter.resolve(url); }
    task.waiters.clear();
  }
}
