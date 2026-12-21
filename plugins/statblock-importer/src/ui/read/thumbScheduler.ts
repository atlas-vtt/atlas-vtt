import type { BitmapCache } from '../../worker/bitmapCache';
import type { PageBitmap } from '../../worker/protocol';

/** How long after a high-speed fling ends before thumbnails settle and render. */
export const THUMB_WAIT_MS = 60;
/** Brief delay before mounted overscan rows enqueue on slow scroll / mount so visible rows claim workers first. */
export const OVERSCAN_DELAY_MS = 20;
/** Single-event scroll jump (px) that immediately classifies as a fling / scrollbar drag. */
export const FLING_JUMP_PX = 400;
/** Scroll velocity (px/s) above which thumbnails hold off until deceleration or stop. */
export const FLING_SPEED_PX_S = 2400;
/** Pages ahead of the viewport warmed when idle after a scroll. */
export const PREFETCH_AHEAD = 8;
/** Pages behind the viewport warmed when idle after a scroll. */
export const PREFETCH_BEHIND = 2;

export interface ThumbBounds {
  readonly top: number;
  readonly height: number;
}

export interface WatchedThumb extends ThumbBounds {
  readonly key: string;
  readonly page: number;
  readonly scale: number;
  readonly getBounds?: () => ThumbBounds;
  readonly onBitmap: (bitmap: PageBitmap) => void;
}

export interface ThumbSchedulerConfig {
  readonly cache: BitmapCache;
  readonly fallbackHeight: number;
  readonly getPages: () => readonly number[];
  readonly getScale: (page: number) => number;
  readonly getConcurrency: () => number;
  readonly getMountedRange?: () => { readonly min: number; readonly max: number } | null;
}

interface ActiveJob { readonly key: string; readonly controller: AbortController; readonly tier: 'visible' | 'overscan' | 'prefetch' }
interface WatchedEntry { readonly row: WatchedThumb; controller: AbortController | null }

const boundsOf = (row: WatchedThumb): ThumbBounds => (row.getBounds ? row.getBounds() : row);

/**
 * Velocity-aware, visible-first thumbnail scheduler for a virtualized page strip: visible rows dispatch at 0 ms
 * (closest to viewport center first), overscan rows queue shortly after, fast flings and active sidebar resizes hold
 * off renders until settle, and idle capacity warms pages ahead in the scroll direction.
 */
export class ThumbScheduler {
  private element: HTMLElement | null = null;
  private readonly watched = new Map<string, WatchedEntry>();
  private readonly active = new Map<string, ActiveJob>();
  private readonly prefetched = new Map<string, AbortController>();
  private flinging = false;
  private resizing = false;
  private direction: -1 | 0 | 1 = 0;
  private lastScrollTop = 0;
  private lastScrollAt = 0;
  private flushTimer: number | null = null;
  private overscanTimer: number | null = null;
  private settleTimer: number | null = null;
  private resizeTimer: number | null = null;
  private disposed = false;

  constructor(private readonly config: ThumbSchedulerConfig) {}

  attach(element: HTMLElement | null): void {
    if (this.element === element) return;
    this.element?.removeEventListener('scroll', this.onScroll);
    this.element = element;
    if (!element) return;
    this.lastScrollTop = element.scrollTop;
    this.lastScrollAt = performance.now();
    element.addEventListener('scroll', this.onScroll, { passive: true });
  }

  /** Registers a mounted row needing its exact `(page, scale)` render; returns an unregister callback. */
  watch(row: WatchedThumb): () => void {
    if (this.disposed) return () => undefined;
    const entry: WatchedEntry = { row, controller: null };
    this.watched.set(row.key, entry);
    if (!this.holding) this.scheduleFlush(false);
    return () => {
      if (this.watched.get(row.key) === entry) this.watched.delete(row.key);
      const running = this.active.get(row.key);
      if (running) this.active.delete(row.key);
      entry.controller?.abort();
      if (running) this.maybePrefetch();
    };
  }

  /** Holds off new scale renders while the sidebar resizes so existing bitmaps scale smoothly without worker thrash. */
  notifyResize(waitMs: number): void {
    if (this.disposed) return;
    this.resizing = true;
    this.clearFlushTimers();
    this.cancelPrefetch();
    if (this.resizeTimer !== null) window.clearTimeout(this.resizeTimer);
    this.resizeTimer = window.setTimeout(() => {
      this.resizeTimer = null;
      this.resizing = false;
      if (!this.disposed && !this.flinging) this.flush(true);
    }, waitMs);
  }

  refresh(): void {
    this.cancelPrefetch();
    if (!this.holding && this.watched.size > 0) this.scheduleFlush(false);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.attach(null);
    this.clearTimers();
    this.watched.clear();
    for (const job of this.active.values()) job.controller.abort();
    this.active.clear();
    this.cancelPrefetch();
  }

  private get holding(): boolean { return this.flinging || this.resizing; }

  private readonly onScroll = (): void => {
    if (this.disposed || !this.element) return;
    const now = performance.now();
    const top = this.element.scrollTop;
    const delta = top - this.lastScrollTop;
    const dt = Math.max(1, now - this.lastScrollAt);
    this.lastScrollTop = top;
    this.lastScrollAt = now;
    if (delta === 0) return;
    this.direction = delta > 0 ? 1 : -1;
    const speed = (Math.abs(delta) / dt) * 1000;
    if (Math.abs(delta) >= FLING_JUMP_PX || speed >= FLING_SPEED_PX_S) {
      this.flinging = true;
      this.clearFlushTimers();
      this.cancelPrefetch();
      this.cancelOffscreenActive();
      this.armSettle();
      return;
    }
    if (this.flinging) {
      if (speed < FLING_SPEED_PX_S / 2) {
        this.flinging = false;
        this.clearSettleTimer();
        this.scheduleFlush(true);
      } else this.armSettle();
      return;
    }
    this.cancelPrefetch();
    this.scheduleFlush(false);
  };

  private armSettle(): void {
    this.clearSettleTimer();
    this.settleTimer = window.setTimeout(() => {
      this.settleTimer = null;
      this.flinging = false;
      if (!this.disposed && !this.resizing) this.flush(true);
    }, THUMB_WAIT_MS);
  }

  private scheduleFlush(includeOverscan: boolean): void {
    if (this.disposed || this.holding) return;
    if (this.flushTimer === null) {
      this.flushTimer = window.setTimeout(() => {
        this.flushTimer = null;
        if (!this.disposed && !this.holding) this.flush(includeOverscan);
      }, 0);
    }
    if (!includeOverscan && this.overscanTimer === null) {
      this.overscanTimer = window.setTimeout(() => {
        this.overscanTimer = null;
        if (!this.disposed && !this.holding) this.flush(true);
      }, OVERSCAN_DELAY_MS);
    }
  }

  private flush(includeOverscan: boolean): void {
    if (this.disposed || this.holding) return;
    const { viewTop, viewBottom, viewCenter } = this.viewport();
    const visible: { row: WatchedThumb; score: number }[] = [];
    const overscan: { row: WatchedThumb; score: number }[] = [];
    for (const { row } of this.watched.values()) {
      if (this.active.has(row.key)) continue;
      const cached = this.config.cache.peek(row.page, null, row.scale);
      if (cached) { row.onBitmap(cached); continue; }
      const { top, height } = boundsOf(row);
      const rowBottom = top + height;
      if (rowBottom > viewTop && top < viewBottom) {
        visible.push({ row, score: Math.abs(top + height / 2 - viewCenter) });
      } else if (includeOverscan) {
        const ahead = (this.direction >= 0 && top >= viewBottom) || (this.direction < 0 && rowBottom <= viewTop);
        const dist = rowBottom <= viewTop ? viewTop - rowBottom : top - viewBottom;
        overscan.push({ row, score: (ahead ? 0 : 100_000) + dist });
      }
    }
    visible.sort((a, b) => a.score - b.score);
    overscan.sort((a, b) => a.score - b.score);
    if (visible.length > 0) this.cancelPrefetch();
    for (const { row } of visible) this.startWatched(row, 'visible');
    if (includeOverscan) for (const { row } of overscan) this.startWatched(row, 'overscan');
    if (visible.length === 0 && includeOverscan && overscan.length === 0) this.maybePrefetch();
  }

  private startWatched(row: WatchedThumb, tier: 'visible' | 'overscan'): void {
    const entry = this.watched.get(row.key);
    if (!entry || entry.row !== row) return;
    const controller = new AbortController();
    entry.controller = controller;
    const job: ActiveJob = { key: row.key, controller, tier };
    this.active.set(row.key, job);
    this.config.cache.get(row.page, null, row.scale, controller.signal).then((bitmap) => {
      if (this.active.get(row.key) === job) this.active.delete(row.key);
      if (!controller.signal.aborted && this.watched.get(row.key) === entry) row.onBitmap(bitmap);
      this.maybePrefetch();
    }, () => {
      if (this.active.get(row.key) === job) this.active.delete(row.key);
      this.maybePrefetch();
    });
  }

  private maybePrefetch(): void {
    if (this.disposed || this.holding || this.direction === 0 || this.active.size > 0 || this.flushTimer !== null) return;
    const pages = this.config.getPages();
    const anchor = pages.length > 0 ? (this.config.getMountedRange?.() ?? this.anchorIndices(pages)) : null;
    if (!anchor) return;
    const targets: number[] = [];
    const push = (index: number): void => { const page = pages[index]; if (page !== undefined) targets.push(page); };
    const forward = this.direction > 0;
    for (let step = 1; step <= PREFETCH_AHEAD; step++) push(forward ? anchor.max + step : anchor.min - step);
    for (let step = 1; step <= PREFETCH_BEHIND; step++) push(forward ? anchor.min - step : anchor.max + step);
    const limit = Math.max(1, this.config.getConcurrency());
    for (const page of targets) {
      if (this.prefetched.size >= limit) break;
      const scale = this.config.getScale(page);
      if (scale <= 0 || this.config.cache.peek(page, null, scale) !== null) continue;
      const key = `${page}|${scale}`;
      if (this.prefetched.has(key) || this.watched.has(key)) continue;
      const controller = new AbortController();
      this.prefetched.set(key, controller);
      this.config.cache.get(page, null, scale, controller.signal).then(() => {
        if (this.prefetched.get(key) === controller) this.prefetched.delete(key);
        this.maybePrefetch();
      }, () => { if (this.prefetched.get(key) === controller) this.prefetched.delete(key); });
    }
  }

  private anchorIndices(pages: readonly number[]): { readonly min: number; readonly max: number } | null {
    let min = Infinity;
    let max = -1;
    const indexByPage = new Map(pages.map((page, index) => [page, index] as const));
    for (const { row } of this.watched.values()) {
      const idx = indexByPage.get(row.page);
      if (idx === undefined) continue;
      if (idx < min) min = idx;
      if (idx > max) max = idx;
    }
    return max >= 0 ? { min, max } : null;
  }

  private viewport(): { readonly viewTop: number; readonly viewBottom: number; readonly viewCenter: number } {
    const viewTop = this.element?.scrollTop ?? 0;
    const measured = this.element?.clientHeight ?? 0;
    const viewHeight = measured > 0 ? measured : this.config.fallbackHeight;
    return { viewTop, viewBottom: viewTop + viewHeight, viewCenter: viewTop + viewHeight / 2 };
  }

  private cancelOffscreenActive(): void {
    const { viewTop, viewBottom } = this.viewport();
    for (const [key, job] of this.active) {
      const row = this.watched.get(key)?.row;
      if (!row) { this.active.delete(key); job.controller.abort(); continue; }
      const { top, height } = boundsOf(row);
      if (top + height <= viewTop || top >= viewBottom) { this.active.delete(key); job.controller.abort(); }
    }
  }

  private cancelPrefetch(): void {
    for (const controller of this.prefetched.values()) controller.abort();
    this.prefetched.clear();
  }

  private clearFlushTimers(): void {
    if (this.flushTimer !== null) { window.clearTimeout(this.flushTimer); this.flushTimer = null; }
    if (this.overscanTimer !== null) { window.clearTimeout(this.overscanTimer); this.overscanTimer = null; }
  }

  private clearSettleTimer(): void { if (this.settleTimer !== null) { window.clearTimeout(this.settleTimer); this.settleTimer = null; } }
  private clearTimers(): void {
    this.clearFlushTimers();
    this.clearSettleTimer();
    if (this.resizeTimer !== null) { window.clearTimeout(this.resizeTimer); this.resizeTimer = null; }
  }
}
