// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BitmapCache } from '../../src/worker/bitmapCache';
import type { PageBitmap } from '../../src/worker/protocol';
import { OVERSCAN_DELAY_MS, PREFETCH_AHEAD, PREFETCH_BEHIND, THUMB_WAIT_MS, ThumbScheduler } from '../../src/ui/read/thumbScheduler';

interface RenderCall {
  readonly page: number;
  readonly scale: number;
  readonly signal: AbortSignal;
  readonly finish: () => void;
}

const makeBitmap = (page: number): PageBitmap => ({
  width: 100 + page,
  height: 150,
  bitmap: null,
  rgba: new Uint8ClampedArray(16).fill(255),
});

function harness(totalPages = 50, concurrency = 3) {
  const calls: RenderCall[] = [];
  const cache = new BitmapCache((page, _rect, scale, signal) => new Promise<PageBitmap>((resolve, reject) => {
    signal.addEventListener('abort', () => reject(new Error('Cancelled.')), { once: true });
    calls.push({ page, scale, signal, finish: () => resolve(makeBitmap(page)) });
  }));
  const pages = Array.from({ length: totalPages }, (_, i) => i);
  const scroller = document.createElement('div');
  Object.defineProperty(scroller, 'clientHeight', { value: 600, configurable: true });
  let mountedRange: { readonly min: number; readonly max: number } | null = null;
  const scheduler = new ThumbScheduler({
    cache,
    fallbackHeight: 600,
    getPages: () => pages,
    getScale: () => 0.5,
    getConcurrency: () => concurrency,
    getMountedRange: () => mountedRange,
  });
  scheduler.attach(scroller);
  const setMounted = (min: number, max: number): void => { mountedRange = { min, max }; };
  return { calls, cache, scroller, scheduler, setMounted };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('ThumbScheduler', () => {
  it('dispatches visible rows immediately (0 ms), closest to viewport center first, ahead of overscan', () => {
    const { calls, scroller, scheduler } = harness();
    scroller.scrollTop = 1000;
    const received: number[] = [];
    // Viewport is [1000, 1600], center = 1300.
    // Mount overscan-above (page 2, [400, 700]), visible-top (page 4, [1000, 1200]),
    // visible-center (page 5, [1200, 1400]), visible-bottom (page 6, [1400, 1600]),
    // overscan-below (page 8, [1800, 2000]) in DOM order.
    const rows = [
      { page: 2, top: 400, height: 200 },
      { page: 4, top: 1000, height: 200 },
      { page: 5, top: 1200, height: 200 },
      { page: 6, top: 1400, height: 200 },
      { page: 8, top: 1800, height: 200 },
    ];
    for (const row of rows) {
      scheduler.watch({ key: `${row.page}|0.5`, page: row.page, scale: 0.5, top: row.top, height: row.height, onBitmap: () => received.push(row.page) });
    }
    // 0 ms flush dispatches strictly visible rows only, center-most (page 5) first!
    vi.advanceTimersByTime(0);
    expect(calls.map((c) => c.page)).toEqual([5, 4, 6]);
    // Overscan rows arrive after OVERSCAN_DELAY_MS, ahead-in-direction (page 8) before behind (page 2).
    vi.advanceTimersByTime(OVERSCAN_DELAY_MS);
    expect(calls.map((c) => c.page)).toEqual([5, 4, 6, 8, 2]);
    scheduler.dispose();
  });

  it('starts visible rows immediately on slow scroll without waiting THUMB_WAIT_MS', () => {
    const { calls, scroller, scheduler } = harness();
    scroller.scrollTop = 0;
    vi.advanceTimersByTime(100);
    // Slow browse: 80 px in 100 ms = 800 px/s (< FLING_SPEED_PX_S).
    scroller.scrollTop = 80;
    scroller.dispatchEvent(new Event('scroll'));
    scheduler.watch({ key: '1|0.5', page: 1, scale: 0.5, top: 200, height: 200, onBitmap: () => undefined });
    vi.advanceTimersByTime(0);
    expect(calls.map((c) => c.page)).toEqual([1]);
    scheduler.dispose();
  });

  it('holds off during a fast fling, cancels offscreen work, and flushes immediately on settle', () => {
    const { calls, scroller, scheduler } = harness();
    const unwatch0 = scheduler.watch({ key: '0|0.5', page: 0, scale: 0.5, top: 0, height: 200, onBitmap: () => undefined });
    vi.advanceTimersByTime(0);
    expect(calls.map((c) => c.page)).toEqual([0]);

    // Fast fling jumps past page 0 to scrollTop = 5000.
    scroller.scrollTop = 5000;
    scroller.dispatchEvent(new Event('scroll'));
    // Offscreen page 0 is aborted immediately before virtualizer even unmounts it.
    expect(calls[0]?.signal.aborted).toBe(true);
    unwatch0();

    // Rows flown past during fling do not render.
    const unwatchPassing = scheduler.watch({ key: '15|0.5', page: 15, scale: 0.5, top: 5000, height: 200, onBitmap: () => undefined });
    vi.advanceTimersByTime(16);
    expect(calls).toHaveLength(1);
    unwatchPassing();

    // Another fling jump to 10_000, then stop.
    scroller.scrollTop = 10_000;
    scroller.dispatchEvent(new Event('scroll'));
    scheduler.watch({ key: '30|0.5', page: 30, scale: 0.5, top: 10_000, height: 200, onBitmap: () => undefined });
    vi.advanceTimersByTime(THUMB_WAIT_MS - 1);
    expect(calls).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(calls.map((c) => c.page)).toEqual([0, 30]);
    scheduler.dispose();
  });

  it('prefetches pages in the scroll direction once mounted rows finish, and cancels prefetch when a new visible row arrives', async () => {
    const { calls, scroller, scheduler, setMounted } = harness(50, 2);
    setMounted(10, 12);
    scroller.scrollTop = 3000;
    scheduler.attach(null);
    scheduler.attach(scroller);
    vi.advanceTimersByTime(200);
    // Slow scroll downward establishes direction = +1.
    scroller.scrollTop = 3050;
    scroller.dispatchEvent(new Event('scroll'));
    scheduler.watch({ key: '11|0.5', page: 11, scale: 0.5, top: 3100, height: 200, onBitmap: () => undefined });
    vi.advanceTimersByTime(0);
    expect(calls.map((c) => c.page)).toEqual([11]);

    // Finish the visible row → prefetch kicks in ahead of mountedRange.max (12): pages 13, 14 (capped at concurrency 2).
    const flushMicrotasks = async (): Promise<void> => {
      for (let tick = 0; tick < 4; tick++) await Promise.resolve();
    };
    calls[0]?.finish();
    await flushMicrotasks();
    expect(calls.slice(1).map((c) => c.page)).toEqual([13, 14]);

    // Complete prefetches one by one and confirm all PREFETCH_AHEAD + PREFETCH_BEHIND pages warm.
    for (let i = 1; i < calls.length; i++) {
      calls[i]?.finish();
      await flushMicrotasks();
    }
    const prefetchedPages = calls.slice(1).map((c) => c.page);
    expect(prefetchedPages.slice(0, PREFETCH_AHEAD)).toEqual([13, 14, 15, 16, 17, 18, 19, 20]);
    expect(prefetchedPages.slice(PREFETCH_AHEAD)).toEqual([9, 8].slice(0, PREFETCH_BEHIND));

    // Scroll upward (direction = -1) and ensure a newly watched visible row cancels active upward prefetch.
    setMounted(25, 27);
    vi.advanceTimersByTime(200);
    scroller.scrollTop = 3000;
    scroller.dispatchEvent(new Event('scroll'));
    vi.advanceTimersByTime(OVERSCAN_DELAY_MS);
    const upwardPrefetch = calls.filter((c) => c.page < 25 && !c.signal.aborted && c.page >= 23);
    expect(upwardPrefetch.length).toBeGreaterThan(0);

    scheduler.watch({ key: '26|0.5', page: 26, scale: 0.5, top: 3050, height: 200, onBitmap: () => undefined });
    vi.advanceTimersByTime(0);
    for (const job of upwardPrefetch) expect(job.signal.aborted).toBe(true);
    scheduler.dispose();
  });

  it('holds off renders during active sidebar resize via notifyResize and reads updated bounds via getBounds', () => {
    const { calls, scroller, scheduler } = harness();
    scroller.scrollTop = 0;
    const bounds = { top: 0, height: 200 };
    scheduler.notifyResize(140);
    scheduler.watch({ key: '0|0.625', page: 0, scale: 0.625, top: 0, height: 200, getBounds: () => bounds, onBitmap: () => undefined });
    // Continuous resize notifications reset the debounce and hold off worker renders.
    vi.advanceTimersByTime(100);
    expect(calls).toHaveLength(0);
    bounds.height = 280;
    scheduler.notifyResize(140);
    vi.advanceTimersByTime(139);
    expect(calls).toHaveLength(0);
    // Once resize settles for 140 ms, the row renders once at the final scale.
    vi.advanceTimersByTime(1);
    expect(calls.map((c) => [c.page, c.scale])).toEqual([[0, 0.625]]);
    scheduler.dispose();
  });
});
