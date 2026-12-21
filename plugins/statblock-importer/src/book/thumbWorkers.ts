import type { PdfDocInfo } from '../source/pdfTypes';
import type { PdfWorkerClient } from '../worker/PdfWorkerClient';
import { WorkerTaskError, type PageBitmap, type PdfFileInput } from '../worker/protocol';
import type { PdfWorkers } from './pdfDocument';
import { openRenderers } from './workerScanPages';

/** Helper workers idle this long without a thumbnail render are released so they hold no RAM while the reader rests. */
export const THUMB_HELPER_IDLE_MS = 10_000;

/** Extra PDF workers opened beside the primary worker while the thumbnail strip is active: 0 on small machines, up to 2. */
export function thumbHelperCount(): number {
  const cores = typeof navigator !== 'undefined' && navigator.hardwareConcurrency > 0 ? navigator.hardwareConcurrency : 4;
  return Math.max(0, Math.min(2, Math.floor(cores / 4)));
}

export interface ThumbWorkerPoolDeps {
  readonly file: () => Promise<PdfFileInput | null>;
  readonly known: () => PdfDocInfo | null;
  readonly workers: PdfWorkers;
  readonly layers: () => Readonly<Record<string, boolean>> | undefined;
  readonly renderPrimary: (page: number, scale: number, signal: AbortSignal) => Promise<PageBitmap>;
  readonly helperCount?: number;
  readonly idleMs?: number;
}

interface HelperSlot {
  readonly client: PdfWorkerClient;
  busy: number;
}

/**
 * Lazy helper PDF workers for sidebar thumbnails: while the thumbnail list is open (`retain`), up to two helper workers
 * hold the same PDF beside the primary worker so a visible screen of thumbnails renders in parallel without starving
 * main-page `render` and `text` lanes. Helpers are released immediately when the list closes, layers change, the document
 * rests/closes, or after `idleMs` without thumbnail activity.
 */
export class ThumbWorkerPool {
  private helpers: HelperSlot[] = [];
  private opening: Promise<void> | null = null;
  private readonly waiters: (() => void)[] = [];
  private generation = 0;
  private retainCount = 0;
  private active = 0;
  private primaryBusy = 0;
  private idleTimer: number | null = null;
  private closed = false;
  private readonly targetHelpers: number;
  private readonly idleMs: number;

  constructor(private readonly deps: ThumbWorkerPoolDeps) {
    this.targetHelpers = Math.max(0, deps.helperCount ?? thumbHelperCount());
    this.idleMs = deps.idleMs ?? THUMB_HELPER_IDLE_MS;
  }

  /** Marks the thumbnail list active and warms helper workers; call the returned handle on unmount. */
  retain(): () => void {
    if (this.closed) return () => undefined;
    this.retainCount++;
    this.clearIdleTimer();
    this.ensureHelpers();
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.retainCount = Math.max(0, this.retainCount - 1);
      if (this.retainCount === 0) this.releaseHelpers();
    };
  }

  /** Number of thumbnail renders this pool can run in parallel right now (primary + helpers). */
  concurrency(): number {
    if (this.helpers.length > 0) return 1 + this.helpers.length;
    return 1 + (this.retainCount > 0 ? this.targetHelpers : 0);
  }

  /** Renders one thumbnail on the idlest worker, preferring idle helpers so the primary worker stays free for main pages. */
  async render(page: number, scale: number, signal: AbortSignal): Promise<PageBitmap> {
    if (signal.aborted) throw new WorkerTaskError('aborted', 'Cancelled.');
    this.clearIdleTimer();
    if (this.retainCount > 0 && this.helpers.length === 0) this.ensureHelpers();
    // While helpers are still cold-starting and primary already holds a render, hold extra requests briefly so they
    // stripe across the newly opened helpers instead of piling onto the primary worker's serial queue.
    while (!this.closed && this.helpers.length === 0 && this.opening !== null && this.primaryBusy > 0) {
      await this.waitForWorker(signal);
      if (signal.aborted) throw new WorkerTaskError('aborted', 'Cancelled.');
    }
    const slot = this.pickHelper();
    this.active++;
    if (slot) {
      slot.busy++;
      const gen = this.generation;
      try {
        return await slot.client.call({ method: 'render', page, rect: null, scale }, { lane: 'preload', signal });
      } catch (error: unknown) {
        if (error instanceof WorkerTaskError && (error.kind === 'file-gone' || error.kind === 'disposed' || error.kind === 'no-document')) {
          this.dropHelper(slot);
          if (this.generation === gen && !signal.aborted && !this.closed) return await this.renderOnPrimary(page, scale, signal);
        }
        throw error;
      } finally {
        slot.busy = Math.max(0, slot.busy - 1);
        this.finishRender();
      }
    }
    try {
      return await this.renderOnPrimary(page, scale, signal);
    } finally {
      this.finishRender();
    }
  }

  /** Drops helpers after a PDF layer change so the next thumbnail burst reopens them with the updated overrides. */
  invalidate(): void {
    this.releaseHelpers();
  }

  /** Releases all helper workers (document rest). */
  release(): void {
    this.releaseHelpers();
  }

  /** Permanently closes the pool (document close). */
  close(): void {
    this.closed = true;
    this.retainCount = 0;
    this.releaseHelpers();
    this.wakeAllWaiters();
  }

  private async renderOnPrimary(page: number, scale: number, signal: AbortSignal): Promise<PageBitmap> {
    this.primaryBusy++;
    try {
      return await this.deps.renderPrimary(page, scale, signal);
    } finally {
      this.primaryBusy = Math.max(0, this.primaryBusy - 1);
      if (this.primaryBusy === 0) this.wakeNextWaiter();
    }
  }

  private waitForWorker(signal: AbortSignal): Promise<void> {
    return new Promise<void>((resolve) => {
      if (signal.aborted) {
        resolve();
        return;
      }
      const wake = (): void => {
        signal.removeEventListener('abort', onAbort);
        resolve();
      };
      const onAbort = (): void => {
        const index = this.waiters.indexOf(wake);
        if (index >= 0) this.waiters.splice(index, 1);
        resolve();
      };
      this.waiters.push(wake);
      signal.addEventListener('abort', onAbort, { once: true });
    });
  }

  private wakeNextWaiter(): void {
    const next = this.waiters.shift();
    next?.();
  }

  private wakeAllWaiters(): void {
    while (this.waiters.length > 0) this.waiters.shift()?.();
  }

  private pickHelper(): HelperSlot | null {
    if (this.helpers.length === 0) return null;
    let best: HelperSlot | null = null;
    for (const slot of this.helpers) {
      if (!best || slot.busy < best.busy) best = slot;
    }
    if (!best) return null;
    // Prefer any idle helper over the primary worker; otherwise balance across all workers.
    return best.busy === 0 || best.busy <= this.primaryBusy ? best : null;
  }

  private ensureHelpers(): void {
    if (this.closed || this.targetHelpers === 0 || this.helpers.length > 0 || this.opening !== null) return;
    const gen = this.generation;
    this.opening = openRenderers(this.targetHelpers, {
      file: this.deps.file,
      known: this.deps.known,
      workers: this.deps.workers,
      layers: this.deps.layers,
    }).then((opened) => {
      if (this.closed || this.generation !== gen || (this.retainCount === 0 && this.active === 0 && this.waiters.length === 0)) {
        for (const client of opened) this.deps.workers.release(client);
        return;
      }
      this.helpers = opened.map((client) => ({ client, busy: 0 }));
      if (this.active === 0 && this.waiters.length === 0) this.scheduleIdleRelease();
    }, () => undefined).finally(() => {
      this.opening = null;
      if (this.generation !== gen && this.retainCount > 0 && !this.closed) this.ensureHelpers();
      this.wakeAllWaiters();
    });
  }

  private dropHelper(slot: HelperSlot): void {
    const index = this.helpers.indexOf(slot);
    if (index < 0) return;
    this.helpers.splice(index, 1);
    this.deps.workers.release(slot.client);
  }

  private finishRender(): void {
    this.active = Math.max(0, this.active - 1);
    if (this.active === 0 && this.helpers.length > 0) this.scheduleIdleRelease();
  }

  private scheduleIdleRelease(): void {
    this.clearIdleTimer();
    if (this.idleMs <= 0) return;
    this.idleTimer = window.setTimeout(() => {
      this.idleTimer = null;
      if (this.active === 0) this.releaseHelpers();
    }, this.idleMs);
  }

  private clearIdleTimer(): void {
    if (this.idleTimer === null) return;
    window.clearTimeout(this.idleTimer);
    this.idleTimer = null;
  }

  private releaseHelpers(): void {
    this.generation++;
    this.clearIdleTimer();
    const toRelease = this.helpers;
    this.helpers = [];
    for (const { client } of toRelease) this.deps.workers.release(client);
  }
}
