import { afterEach, describe, expect, it, vi } from 'vitest';
import { BitmapCache } from '../../src/worker/bitmapCache';
import type { PageBitmap } from '../../src/worker/protocol';
import { fallbackThumbnail, thumbCache, thumbScale } from '../../src/ui/read/pageThumbs';
import { NO_CROP } from '../../src/read/pageCrop';
import { clearBookWarmCaches, MAX_CONCURRENT_DECODES, MAX_CONCURRENT_ENCODES, ThumbWarmCache, type WarmThumbCodec } from '../../src/ui/read/thumbWarmCache';

function fakeBitmap(width: number, height: number, onClose?: () => void): PageBitmap {
  const bitmap = { width, height, close: () => { (bitmap as { width: number }).width = 0; onClose?.(); } } as unknown as ImageBitmap;
  return { width, height, bitmap, rgba: null };
}

function fakeCodec(blobSize = 1024, delayDecode?: () => Promise<void>): { readonly codec: WarmThumbCodec; readonly decodedCloses: number[] } {
  const decodedCloses: number[] = [];
  const codec: WarmThumbCodec = {
    encode: (bitmap) => Promise.resolve(new Blob([new Uint8Array(blobSize)], { type: 'image/webp' })),
    decode: async (_blob, width, height) => {
      if (delayDecode) await delayDecode();
      return fakeBitmap(width, height, () => decodedCloses.push(width));
    },
  };
  return { codec, decodedCloses };
}

afterEach(() => {
  clearBookWarmCaches();
});

describe('ThumbWarmCache & cache reuse', () => {
  it('captures evicted thumbnails and decodes them without re-rendering from the worker', async () => {
    const { codec } = fakeCodec(2048);
    const warm = new ThumbWarmCache({ count: 10, bytes: 100_000 }, codec);
    const closed: number[] = [];
    let renders = 0;
    const hot = new BitmapCache(
      async (page, _rect, scale, signal) => {
        const key = `${page}|page|${scale}`;
        if (warm.has(key)) {
          const hit = await warm.decode(key, signal);
          if (hit) return hit;
        }
        renders++;
        return fakeBitmap(100 + page, 150, () => closed.push(page));
      },
      { count: 2, bytes: 10_000_000 },
      undefined,
      (key, bitmap) => warm.capture(key, bitmap),
    );
    const signal = new AbortController().signal;
    await hot.get(0, null, 0.5, signal);
    await hot.get(1, null, 0.5, signal);
    // Page 2 evicts page 0 from hot LRU -> captured into warm cache and hot bitmap closed.
    await hot.get(2, null, 0.5, signal);
    await Promise.resolve();
    expect(closed).toEqual([0]);
    expect(warm.has('0|page|0.5')).toBe(true);
    expect(renders).toBe(3);

    // Scrolling back to page 0 decodes from warm cache with zero worker render!
    const restored = await hot.get(0, null, 0.5, signal);
    expect(restored.width).toBe(100);
    expect(renders).toBe(3);
  });

  it('evicts oldest warm blobs when count or byte limits are exceeded', async () => {
    const { codec } = fakeCodec(1000);
    const warm = new ThumbWarmCache({ count: 3, bytes: 2500 }, codec);
    for (let i = 0; i < 4; i++) warm.capture(`p${i}`, fakeBitmap(100, 100));
    await Promise.resolve();
    // Byte limit 2500 fits at most 2 blobs of 1000 bytes each (the newest two: p2 and p3).
    expect(warm.size).toBe(2);
    expect(warm.totalBytes).toBe(2000);
    expect([warm.has('p0'), warm.has('p1'), warm.has('p2'), warm.has('p3')]).toEqual([false, false, true, true]);
  });

  it('closes a warm-decoded bitmap if aborted while decoding', async () => {
    let releaseDecode!: () => void;
    const { codec, decodedCloses } = fakeCodec(512, () => new Promise<void>((r) => { releaseDecode = r; }));
    const warm = new ThumbWarmCache({ count: 10, bytes: 100_000 }, codec);
    warm.capture('k', fakeBitmap(220, 300));
    await Promise.resolve();
    const stop = new AbortController();
    const pending = warm.decode('k', stop.signal);
    stop.abort();
    releaseDecode();
    expect(await pending).toBeNull();
    expect(decodedCloses).toEqual([220]);
  });

  it('ignores in-flight encode completions after clear()', async () => {
    let resolveEncode!: (blob: Blob) => void;
    const codec: WarmThumbCodec = {
      encode: () => new Promise<Blob>((r) => { resolveEncode = r; }),
      decode: () => Promise.resolve(fakeBitmap(100, 100)),
    };
    const warm = new ThumbWarmCache({ count: 10, bytes: 100_000 }, codec);
    warm.capture('stale', fakeBitmap(100, 100));
    warm.clear();
    resolveEncode(new Blob([new Uint8Array(500)]));
    await Promise.resolve();
    expect(warm.size).toBe(0);
  });

  it('reuses nearby-scale thumbnail or main-reader bitmap as immediate fallback without calling the worker', async () => {
    const mainReaderBitmap = fakeBitmap(600, 800);
    const pageThumbnail = vi.fn((page: number, scale: number) => Promise.resolve(fakeBitmap(Math.round(612 * scale), Math.round(792 * scale))));
    const doc = {
      pageThumbnail,
      renderRevision: () => 0,
      cachedAnyPageImage: (page: number) => (page === 5 ? mainReaderBitmap : null),
    };
    const cache = thumbCache(doc);
    if (!cache) throw new Error('expected cache');
    // Page 5 is already rendered by main reader -> instant fallback before any thumbnail render.
    expect(fallbackThumbnail(doc, cache, 5)).toBe(mainReaderBitmap);
    expect(fallbackThumbnail(doc, cache, 6)).toBeNull();
    // Render page 6 at scale 0.375 -> when sidebar resizes to scale 0.75, 0.375 serves as immediate fallback.
    const small = await cache.get(6, null, 0.375, new AbortController().signal);
    expect(cache.peek(6, null, 0.75)).toBeNull();
    expect(fallbackThumbnail(doc, cache, 6)).toBe(small);
    expect(pageThumbnail).toHaveBeenCalledTimes(1);
  });

  it('caps ultra-wide resized sidebar thumbnail resolution while keeping standard widths crisp', () => {
    // Standard 224 px @ 2x = 448 px -> 0.75 (exact).
    expect(thumbScale(612, NO_CROP, 224, 2)).toBe(0.75);
    // Ultra-wide 500 px @ 2x would want 1000 px (scale 1.75), capped at 640 px -> 1.125.
    expect(thumbScale(612, NO_CROP, 500, 2)).toBe(1.125);
  });

  it('caps concurrent encodes during eviction bursts and deduplicates in-flight keys', async () => {
    const pending: ((blob: Blob) => void)[] = [];
    const codec: WarmThumbCodec = {
      encode: () => new Promise<Blob>((resolve) => { pending.push(resolve); }),
      decode: () => Promise.resolve(fakeBitmap(100, 100)),
    };
    const warm = new ThumbWarmCache({ count: 20, bytes: 100_000 }, codec);
    // Duplicate key while in flight only encodes once.
    warm.capture('dup', fakeBitmap(100, 100));
    warm.capture('dup', fakeBitmap(100, 100));
    // Burst past MAX_CONCURRENT_ENCODES drops excess captures rather than piling up OffscreenCanvases.
    for (let i = 0; i < MAX_CONCURRENT_ENCODES + 5; i++) warm.capture(`p${i}`, fakeBitmap(100, 100));
    expect(pending).toHaveLength(MAX_CONCURRENT_ENCODES);
    for (const finish of pending) finish(new Blob([new Uint8Array(128)]));
    await Promise.resolve();
    expect(warm.size).toBe(MAX_CONCURRENT_ENCODES);
  });

  it('bounds concurrent warm decodes and cancels queued decodes before invoking codec.decode', async () => {
    const pending: (() => void)[] = [];
    let decodeStarts = 0;
    const codec: WarmThumbCodec = {
      encode: () => Promise.resolve(new Blob([new Uint8Array(64)])),
      decode: async (_blob, width, height) => {
        decodeStarts++;
        await new Promise<void>((resolve) => { pending.push(resolve); });
        return fakeBitmap(width, height);
      },
    };
    const warm = new ThumbWarmCache({ count: 20, bytes: 100_000 }, codec);
    for (let i = 0; i < MAX_CONCURRENT_DECODES + 3; i++) {
      warm.capture(`k${i}`, fakeBitmap(100 + i, 100));
      await Promise.resolve();
    }

    const controllers = Array.from({ length: MAX_CONCURRENT_DECODES + 3 }, () => new AbortController());
    const results = controllers.map((c, i) => warm.decode(`k${i}`, c.signal));
    // Only MAX_CONCURRENT_DECODES start immediately; the rest wait in the queue.
    expect(decodeStarts).toBe(MAX_CONCURRENT_DECODES);
    // Abort one queued decode before a slot frees up: it resolves to null without ever calling codec.decode.
    controllers[MAX_CONCURRENT_DECODES]!.abort();
    expect(await results[MAX_CONCURRENT_DECODES]).toBeNull();
    // Finish active decodes so the remaining queued decodes run.
    while (pending.length > 0) {
      pending.shift()!();
      await Promise.resolve();
      await Promise.resolve();
    }
    expect(decodeStarts).toBe(MAX_CONCURRENT_DECODES + 2);
    expect((await Promise.all(results)).filter((b) => b !== null)).toHaveLength(MAX_CONCURRENT_DECODES + 2);
  });
});
