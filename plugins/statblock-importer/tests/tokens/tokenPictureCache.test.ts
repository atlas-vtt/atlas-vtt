import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Crop, DraftToken } from '../../src/scanJob/book/bookDraft';
import { drawTokenPicture } from '../../src/tokens/drawTokenPicture';
import { TokenPictures } from '../../src/tokens/TokenPictures';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const makeToken = (id: string, page: number, x = 20, name = id): DraftToken => ({
  id,
  name,
  crop: { page, rect: [x, 20, x + 100, 120] },
});

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe('TokenPictures caching and retry behavior', () => {
  it('skips redundant work on name-only edits and avoids retrying a failed render on unrelated store updates', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    let attempts = 0;
    let shouldFail = true;
    const pictures = new TokenPictures((_crop, side) => {
      attempts++;
      if (shouldFail) return Promise.reject(new Error('render failed'));
      return Promise.resolve({ width: side, height: side, close: () => undefined });
    });

    const first = makeToken('t1', 0);
    pictures.follow([]);
    pictures.follow([first]);
    await settle();
    expect(attempts).toBe(1);

    // Repeated store updates (same array or name-only rename) must not re-trigger the failing draw.
    for (let i = 0; i < 10; i++) {
      pictures.follow([first]);
      pictures.follow([{ ...first, name: `Renamed ${i}` }]);
      await settle();
    }
    expect(attempts).toBe(1);

    // Moving the token or explicitly asking via want() retries cleanly.
    shouldFail = false;
    pictures.want(first, 128);
    await settle();
    expect(attempts).toBe(2);
    expect(pictures.picture('t1')?.width).toBe(128);
    pictures.dispose();
  });

  it('notifies subscribers once when removing multiple tokens together', async () => {
    const tokens = [makeToken('a', 0), makeToken('b', 1), makeToken('c', 2)];
    let closed = 0;
    const pictures = new TokenPictures((_crop, side) => Promise.resolve({ width: side, height: side, close: () => { closed++; } }));
    pictures.follow(tokens);
    for (const token of tokens) pictures.want(token, 128);
    await settle();

    let notifications = 0;
    pictures.subscribe(() => { notifications++; });
    pictures.follow([]);

    expect([closed, notifications]).toEqual([3, 1]);
    pictures.dispose();
  });
});

describe('drawTokenPicture cached-page fast path', () => {
  it('crops directly from a cached full-page bitmap when sharp enough, skipping the PDF worker', async () => {
    const createCalls: unknown[][] = [];
    const fakeCrop = { width: 128, height: 128, close: vi.fn() } as unknown as ImageBitmap;
    vi.stubGlobal('createImageBitmap', (...args: unknown[]) => {
      createCalls.push(args);
      return Promise.resolve(fakeCrop);
    });

    const pageBitmap = { width: 1200, height: 1600, close: vi.fn() } as unknown as ImageBitmap;
    const pageImage = vi.fn(() => Promise.reject(new Error('worker should not be called')));
    const draw = drawTokenPicture({
      pageImage,
      cachedAnyPageImage: (page) => (page === 2 ? { width: 1200, height: 1600, bitmap: pageBitmap, rgba: null } : null),
      pageSize: () => ({ width: 600, height: 800 }),
    });

    const crop: Crop = { page: 2, rect: [100, 150, 200, 250] };
    const result = await draw(crop, 128, new AbortController().signal);

    expect(result).toBe(fakeCrop);
    expect(pageImage).not.toHaveBeenCalled();
    expect(createCalls).toEqual([[pageBitmap, 200, 300, 200, 200, { resizeWidth: 128, resizeHeight: 128, resizeQuality: 'high' }]]);
  });

  it('falls back to document.pageImage when the cached page has lower resolution than requested', async () => {
    const fakeResult = { width: 160, height: 160, close: vi.fn() } as unknown as ImageBitmap;
    const createBitmap = vi.fn(() => Promise.resolve(fakeResult));
    vi.stubGlobal('createImageBitmap', createBitmap);

    const lowResPage = { width: 300, height: 400, close: vi.fn() } as unknown as ImageBitmap;
    const regionBitmap = { width: 160, height: 160, close: vi.fn() } as unknown as ImageBitmap;
    const pageImage = vi.fn(() => Promise.resolve({ width: 160, height: 160, bitmap: regionBitmap, rgba: null }));
    const draw = drawTokenPicture({
      pageImage,
      cachedAnyPageImage: () => ({ width: 300, height: 400, bitmap: lowResPage, rgba: null }),
      pageSize: () => ({ width: 600, height: 800 }),
    });

    const crop: Crop = { page: 0, rect: [50, 50, 150, 150] };
    const result = await draw(crop, 160, new AbortController().signal);

    expect(result).toBe(fakeResult);
    expect(pageImage).toHaveBeenCalledTimes(1);
    expect(createBitmap).toHaveBeenCalledWith(regionBitmap, { resizeWidth: 160, resizeHeight: 160, resizeQuality: 'high' });
  });
});
