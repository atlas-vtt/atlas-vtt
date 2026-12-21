import { describe, expect, it } from 'vitest';
import { NO_CROP } from '../../src/read/pageCrop';
import { THUMB_LIMITS, thumbCache, thumbHeight, thumbScale } from '../../src/ui/read/pageThumbs';
import type { PageBitmap } from '../../src/worker/protocol';

/** A drawn thumbnail whose closing is seen, as large as a page drawn at `scale` would be. */
function bitmapAt(scale: number, closed: Set<number>, page: number): PageBitmap {
  const width = Math.round(612 * scale);
  const height = Math.round(792 * scale);
  const bitmap = { width, height, close: () => closed.add(page) } as unknown as ImageBitmap;
  return { width, height, bitmap, rgba: null };
}

/** A document that draws thumbnails at once, counting what it was asked for, at render revision `revision.now`. */
function thumbDocument(closed: Set<number>, revision = { now: 0 }): { readonly asked: number[]; readonly revision: { now: number }; readonly pageThumbnail: (page: number, scale: number) => Promise<PageBitmap>; readonly renderRevision: () => number } {
  const asked: number[] = [];
  return {
    asked,
    revision,
    pageThumbnail: (page, scale) => {
      asked.push(page);
      return Promise.resolve(bitmapAt(scale, closed, page));
    },
    renderRevision: () => revision.now,
  };
}

const kept = (cache: NonNullable<ReturnType<typeof thumbCache>>, pages: number, scale: number): number[] => Array.from({ length: pages }, (_, page) => page).filter((page) => cache.peek(page, null, scale) !== null);

describe('the side panel\'s page thumbnails, kept', () => {
  it('keeps the last thumbnails shown up to its bound, and closes each one it lets go', async () => {
    const closed = new Set<number>();
    const document = thumbDocument(closed);
    const cache = thumbCache(document);
    if (!cache) throw new Error('no cache');
    const scale = 0.75;
    for (let page = 0; page < 120; page++) await cache.get(page, null, scale, new AbortController().signal);
    const held = kept(cache, 120, scale);
    expect(held.length).toBeLessThanOrEqual(THUMB_LIMITS.count);
    expect(held.length * 612 * 0.75 * 792 * 0.75 * 4).toBeLessThanOrEqual(THUMB_LIMITS.bytes);
    expect(held.length).toBeGreaterThan(20);
    // The newest are kept, and every one let go was closed.
    expect(held).toEqual(Array.from({ length: held.length }, (_, at) => 120 - held.length + at));
    expect(closed.size).toBe(120 - held.length);
    // One kept is shown again from the cache, without the worker.
    await cache.get(119, null, scale, new AbortController().signal);
    expect(document.asked.length).toBe(120);
  });

  it('is the same cache for the book while its pages draw the same, and a new one once its layers change, the old one closed', async () => {
    const closed = new Set<number>();
    const document = thumbDocument(closed);
    const first = thumbCache(document);
    await first?.get(3, null, 0.5, new AbortController().signal);
    expect(thumbCache(document)).toBe(first);
    document.revision.now = 1;
    const next = thumbCache(document);
    expect([next === first, closed.has(3), next?.peek(3, null, 0.5) ?? null]).toEqual([false, true, null]);
  });

  it('draws none for a document that draws no thumbnails', () => {
    expect(thumbCache({ renderRevision: () => 0 })).toBeNull();
  });

  it('stops a render nobody waits for any more', async () => {
    const stops: AbortSignal[] = [];
    const cache = thumbCache({ pageThumbnail: (_page, _scale, signal) => {
      stops.push(signal);
      return new Promise<PageBitmap>(() => undefined);
    } });
    const row = new AbortController();
    void cache?.get(7, null, 0.5, row.signal).catch(() => undefined);
    expect(stops.map((stop) => stop.aborted)).toEqual([false]);
    row.abort();
    expect(stops.map((stop) => stop.aborted)).toEqual([true]);
  });
});

describe('a page thumbnail\'s size and scale', () => {
  it('fills its width at the screen\'s density, no finer than twice, in the render steps the pages use', () => {
    expect(thumbScale(612, NO_CROP, 224, 1)).toBe(0.375);
    expect(thumbScale(612, NO_CROP, 224, 2)).toBe(0.75);
    expect(thumbScale(612, NO_CROP, 224, 3)).toBe(0.75);
    // Its margins cut off, what is left fills the width: a finer render of the whole page.
    expect(thumbScale(612, { top: 0, right: 0.1, bottom: 0, left: 0.1 }, 224, 2)).toBe(1);
  });

  it('keeps each page\'s own shape, without the margins cut off', () => {
    expect(thumbHeight({ width: 612, height: 792 }, NO_CROP, 224)).toBe(290);
    expect(thumbHeight({ width: 792, height: 612 }, NO_CROP, 224)).toBe(173);
    expect(thumbHeight({ width: 600, height: 800 }, { top: 0.1, right: 0, bottom: 0.1, left: 0 }, 300)).toBe(320);
  });
});
