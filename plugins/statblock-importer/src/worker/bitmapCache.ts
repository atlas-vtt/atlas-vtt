import type { Rect } from '../geometry/rect';
import { WorkerTaskError, type PageBitmap } from './protocol';

/**
 * Renders of page regions, least recently used out (plan §10: at most 40 bitmaps, 200 MB). A card
 * draws its bitmap into its own canvas, so scrolling back draws again from here without the worker;
 * a region asked for twice while it renders is rendered once.
 */

export const MAX_BITMAPS = 40;
export const MAX_BITMAP_BYTES = 200 * 1024 * 1024;
/** Small region crops (e.g. 80 px token thumbnails) keep their own LRU so full-page renders and crops never evict each other. */
export const MAX_REGION_BITMAPS = 256;
export const MAX_REGION_BYTES = 32 * 1024 * 1024;

export interface CacheLimits {
  readonly count: number;
  readonly bytes: number;
}

export type RenderRegion = (page: number, rect: Rect | null, scale: number, signal: AbortSignal) => Promise<PageBitmap>;
export type EvictListener = (key: string, bitmap: PageBitmap) => void;

/** Renders are kept per region and scale step: a card a few pixels wider reuses the same bitmap. */
export function bitmapKey(page: number, rect: Rect | null, scale: number): string {
  const step = scaleStep(scale);
  return `${page}|${rect ? rect.map((value) => value.toFixed(1)).join(',') : 'page'}|${step}`;
}

/** Render scales come in eighths, so a card a few pixels wider reuses the same bitmap. */
const STEPS = 8;

/**
 * The render scale `scale` rounds up to, so a bitmap and the boxes over it agree. Up, not to the nearest: a page drawn
 * from fewer pixels than its box shows soft.
 */
export function scaleStep(scale: number): number {
  return Math.max(1 / STEPS, Math.ceil(scale * STEPS - 1e-6) / STEPS);
}

/** The largest render scale step at or below `scale`, for a ceiling that must not be passed. */
export function scaleStepBelow(scale: number): number {
  return Math.max(1 / STEPS, Math.floor(scale * STEPS + 1e-6) / STEPS);
}

const sizeOf = (bitmap: PageBitmap): number => bitmap.width * bitmap.height * 4;

class BitmapBucket {
  readonly entries = new Map<string, PageBitmap>();
  private bytes = 0;

  constructor(
    private readonly limits: CacheLimits,
    private readonly onEvict?: EvictListener,
  ) {}

  used(key: string): PageBitmap | null {
    const cached = this.entries.get(key);
    if (!cached) return null;
    this.entries.delete(key);
    this.entries.set(key, cached);
    return cached;
  }

  keep(key: string, bitmap: PageBitmap): void {
    const existing = this.entries.get(key);
    if (existing) {
      this.entries.delete(key);
      this.bytes -= sizeOf(existing);
      if (existing !== bitmap) existing.bitmap?.close();
    }
    this.entries.set(key, bitmap);
    this.bytes += sizeOf(bitmap);
    for (const [oldest, entry] of this.entries) {
      if (this.entries.size <= this.limits.count && this.bytes <= this.limits.bytes) break;
      if (oldest === key) break;
      this.entries.delete(oldest);
      this.bytes -= sizeOf(entry);
      this.onEvict?.(oldest, entry);
      entry.bitmap?.close();
    }
  }

  clear(): void {
    for (const bitmap of this.entries.values()) bitmap.bitmap?.close();
    this.entries.clear();
    this.bytes = 0;
  }
}

export class BitmapCache {
  private readonly pages: BitmapBucket;
  private readonly regions: BitmapBucket;
  private readonly pending = new Map<string, { promise: Promise<PageBitmap>; controller: AbortController; waiting: number }>();
  private generation = 0;

  constructor(
    private readonly render: RenderRegion,
    limits: CacheLimits = { count: MAX_BITMAPS, bytes: MAX_BITMAP_BYTES },
    regionLimits: CacheLimits = { count: MAX_REGION_BITMAPS, bytes: MAX_REGION_BYTES },
    onEvict?: EvictListener,
  ) {
    this.pages = new BitmapBucket(limits, onEvict);
    this.regions = new BitmapBucket(regionLimits);
  }

  /** The region's render, from the cache or the worker; the render stops when everyone who asked has let go. */
  get(page: number, rect: Rect | null, scale: number, signal: AbortSignal, onJoin?: (step: number) => void): Promise<PageBitmap> {
    if (signal.aborted) return Promise.reject(new WorkerTaskError('aborted', 'Cancelled.'));
    const step = scaleStep(scale);
    const key = bitmapKey(page, rect, step);
    const bucket = this.bucketFor(rect);
    const cached = bucket.used(key);
    if (cached) return Promise.resolve(cached);
    let job = this.pending.get(key);
    if (job) {
      onJoin?.(step);
    } else {
      const controller = new AbortController();
      const startGen = this.generation;
      const settled = (): void => {
        if (this.pending.get(key) === created) this.pending.delete(key);
      };
      const created = {
        promise: this.render(page, rect, step, controller.signal).then((bitmap) => {
          settled();
          // Do not cache renders that finished after a clear (e.g. layer toggle) or after every waiter aborted.
          if (this.generation !== startGen || controller.signal.aborted) {
            bitmap.bitmap?.close();
            throw new WorkerTaskError('aborted', 'Cancelled.');
          }
          bucket.keep(key, bitmap);
          return bitmap;
        }, (error: unknown) => {
          settled();
          throw error;
        }),
        controller,
        waiting: 0,
      };
      job = created;
      this.pending.set(key, job);
    }
    const shared = job;
    shared.waiting++;
    return new Promise<PageBitmap>((resolve, reject) => {
      let settled = false;
      const finish = (cb: () => void): void => {
        if (settled) return;
        settled = true;
        signal.removeEventListener('abort', onAbort);
        cb();
      };
      const onAbort = (): void => {
        if (settled) return;
        shared.waiting--;
        if (shared.waiting === 0) {
          // A stopped render settles only after this turn; one who asks for the region in it, as a page that moved to
          // another slot does, gets a render of its own instead of sharing this one's cancellation.
          if (this.pending.get(key) === shared) this.pending.delete(key);
          shared.controller.abort();
        }
        finish(() => reject(new WorkerTaskError('aborted', 'Cancelled.')));
      };
      signal.addEventListener('abort', onAbort, { once: true });
      shared.promise.then(
        (bitmap) => finish(() => resolve(bitmap)),
        (error: unknown) => finish(() => reject(error instanceof Error ? error : new Error(String(error)))),
      );
    });
  }

  /** The region's render where the cache holds it, without asking the worker; a render looked up to be shown is the last to go. */
  peek(page: number, rect: Rect | null, scale: number): PageBitmap | null {
    return this.bucketFor(rect).used(bitmapKey(page, rect, scaleStep(scale)));
  }

  /** Any live render kept for `page` and `rect` at any scale, preferring the finest resolution; does not perturb LRU order. */
  peekAny(page: number, rect: Rect | null): PageBitmap | null {
    const prefix = `${page}|${rect ? rect.map((value) => value.toFixed(1)).join(',') : 'page'}|`;
    const bucket = this.bucketFor(rect);
    let best: PageBitmap | null = null;
    let bestPixels = -1;
    for (const [key, entry] of bucket.entries) {
      if (!key.startsWith(prefix)) continue;
      if (entry.bitmap && entry.bitmap.width === 0) continue;
      const pixels = entry.width * entry.height;
      if (pixels > bestPixels) {
        bestPixels = pixels;
        best = entry;
      }
    }
    return best;
  }

  clear(): void {
    this.generation++;
    this.pages.clear();
    this.regions.clear();
    for (const job of this.pending.values()) job.controller.abort();
    this.pending.clear();
  }

  get size(): number {
    return this.pages.entries.size + this.regions.entries.size;
  }

  private bucketFor(rect: Rect | null): BitmapBucket {
    return rect === null ? this.pages : this.regions;
  }
}
