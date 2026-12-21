import { describe, expect, it, vi } from 'vitest';
import { BitmapCache, scaleStep } from '../../src/worker/bitmapCache';
import type { PageBitmap } from '../../src/worker/protocol';

const bitmap = (size: number): PageBitmap => ({ width: size, height: size, bitmap: null, rgba: null });

describe('page renders kept for cards', () => {
  it('renders a region once for everyone who asks while it renders, and keeps it', async () => {
    const render = vi.fn(() => Promise.resolve(bitmap(10)));
    const cache = new BitmapCache(render);
    const [a, b] = await Promise.all([cache.get(1, [0, 0, 10, 10], 2, new AbortController().signal), cache.get(1, [0, 0, 10, 10], 1.99, new AbortController().signal)]);
    expect(a).toBe(b);
    await cache.get(1, [0, 0, 10, 10], 2, new AbortController().signal);
    expect(render).toHaveBeenCalledTimes(1);
  });

  it('lets the least recently used go beyond its limits', async () => {
    const cache = new BitmapCache((page) => Promise.resolve(bitmap(page)), { count: 2, bytes: 1e9 });
    const signal = new AbortController().signal;
    for (const page of [1, 2, 3]) await cache.get(page, null, 1, signal);
    expect(cache.size).toBe(2);
  });

  it('keeps a render that is shown: one looked up last is let go last', async () => {
    const cache = new BitmapCache((page) => Promise.resolve(bitmap(page)), { count: 2, bytes: 1e9 });
    const signal = new AbortController().signal;
    for (const page of [1, 2]) await cache.get(page, null, 1, signal);
    expect(cache.peek(1, null, 1)).not.toBeNull();
    await cache.get(3, null, 1, signal);
    expect([cache.peek(1, null, 1)?.width, cache.peek(2, null, 1)]).toEqual([1, null]);
  });

  it('stops a render nobody waits for any more', async () => {
    let stopped = false;
    const cache = new BitmapCache((_page, _rect, _scale, signal) => new Promise(() => signal.addEventListener('abort', () => { stopped = true; })));
    const first = new AbortController();
    const second = new AbortController();
    const p1 = cache.get(1, null, 1, first.signal);
    const p2 = cache.get(1, null, 1, second.signal);
    first.abort();
    expect(stopped).toBe(false);
    await expect(p1).rejects.toMatchObject({ kind: 'aborted' });
    second.abort();
    expect(stopped).toBe(true);
    await expect(p2).rejects.toMatchObject({ kind: 'aborted' });
  });

  it('rejects an aborted caller immediately even while another caller still awaits the shared render', async () => {
    let resolveRender: (value: PageBitmap) => void = () => undefined;
    let aborted = false;
    const cache = new BitmapCache((_page, _rect, _scale, signal) => new Promise<PageBitmap>((resolve) => {
      signal.addEventListener('abort', () => { aborted = true; });
      resolveRender = resolve;
    }));
    const first = new AbortController();
    const second = new AbortController();
    const p1 = cache.get(5, null, 1, first.signal);
    const p2 = cache.get(5, null, 1, second.signal);
    first.abort();
    await expect(p1).rejects.toMatchObject({ kind: 'aborted' });
    expect(aborted).toBe(false);
    const result = bitmap(20);
    resolveRender(result);
    await expect(p2).resolves.toBe(result);
  });

  it('renders a region again when it is asked for in the turn its last asker let it go', async () => {
    const render = vi.fn((_page: number, _rect: unknown, _scale: number, signal: AbortSignal) => new Promise<PageBitmap>((resolve, reject) => {
      signal.addEventListener('abort', () => reject(new Error('Cancelled.')));
      setTimeout(() => resolve(bitmap(10)), 0);
    }));
    const cache = new BitmapCache(render);
    const shownBefore = new AbortController();
    cache.get(1, null, 1, shownBefore.signal).catch(() => undefined);
    shownBefore.abort();
    await expect(cache.get(1, null, 1, new AbortController().signal)).resolves.toEqual(bitmap(10));
    expect(render).toHaveBeenCalledTimes(2);
  });

  it('rounds scales to eighths, so boxes and pixels agree', () => {
    expect(scaleStep(1.33)).toBe(1.375);
    expect(scaleStep(0.01)).toBe(0.125);
    // Up, never down: a page drawn at 0.25 for a box that wants 0.291 shows soft.
    expect(scaleStep(0.291)).toBe(0.375);
    expect(scaleStep(0.25)).toBe(0.25);
  });

  it('keeps region crops in their own bucket so full pages and token crops do not evict each other', async () => {
    const cache = new BitmapCache((page) => Promise.resolve(bitmap(page + 1)), { count: 2, bytes: 1e9 }, { count: 4, bytes: 1e9 });
    const signal = new AbortController().signal;
    for (const page of [1, 2]) await cache.get(page, null, 1, signal);
    for (let i = 0; i < 4; i++) await cache.get(i, [i * 10, 0, i * 10 + 10, 10], 1, signal);
    expect(cache.peek(1, null, 1)?.width).toBe(2);
    expect(cache.peek(2, null, 1)?.width).toBe(3);
    for (let i = 0; i < 4; i++) expect(cache.peek(i, [i * 10, 0, i * 10 + 10, 10], 1)).not.toBeNull();
    // Evicting in the region bucket drops the oldest region without disturbing full pages.
    await cache.get(4, [40, 0, 50, 10], 1, signal);
    expect(cache.peek(0, [0, 0, 10, 10], 1)).toBeNull();
    expect(cache.peek(4, [40, 0, 50, 10], 1)).not.toBeNull();
    expect(cache.peek(1, null, 1)?.width).toBe(2);
  });

  it('rejects immediately without starting a render when the signal is already aborted', async () => {
    const render = vi.fn(() => Promise.resolve(bitmap(10)));
    const cache = new BitmapCache(render);
    const controller = new AbortController();
    controller.abort();
    await expect(cache.get(0, null, 1, controller.signal)).rejects.toMatchObject({ kind: 'aborted' });
    expect(render).not.toHaveBeenCalled();
  });

  it('discards and closes an in-flight render that resolves after clear (layer toggle)', async () => {
    let resolveRender: (value: PageBitmap) => void = () => undefined;
    const cache = new BitmapCache(() => new Promise<PageBitmap>((resolve) => { resolveRender = resolve; }));
    const pending = cache.get(0, null, 1, new AbortController().signal);
    cache.clear();
    const close = vi.fn();
    resolveRender({ width: 10, height: 10, bitmap: { width: 10, height: 10, close } as unknown as ImageBitmap, rgba: null });
    await expect(pending).rejects.toMatchObject({ kind: 'aborted' });
    expect(close).toHaveBeenCalledTimes(1);
    expect(cache.peek(0, null, 1)).toBeNull();
  });

  it('invokes onJoin when a second caller attaches to an in-flight render', async () => {
    let resolveRender: (value: PageBitmap) => void = () => undefined;
    const cache = new BitmapCache(() => new Promise<PageBitmap>((resolve) => { resolveRender = resolve; }));
    const joined = vi.fn();
    const first = cache.get(2, null, 1.2, new AbortController().signal);
    const second = cache.get(2, null, 1.2, new AbortController().signal, joined);
    expect(joined).toHaveBeenCalledWith(1.25);
    resolveRender(bitmap(10));
    expect(await Promise.all([first, second])).toEqual([bitmap(10), bitmap(10)]);
  });
});
