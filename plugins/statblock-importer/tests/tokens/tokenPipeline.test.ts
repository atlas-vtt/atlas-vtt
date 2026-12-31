import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TokenLibrary } from '../../src/atlas/atlasLibrary';
import type { LibraryToken } from '../../src/scanJob/book/bookDraft';
import type { TokenArt } from '../../src/scanJob/book/bookPlan';
import type { TokenPicture } from '../../src/scanJob/book/libraryTokens';
import { orderTokenWork, runTokenWork, TOKEN_CONCURRENCY, TOKEN_PREFETCH, type ActiveTokenWork } from '../../src/scanJob/book/saveTokens';
import { encodeRenderedPicture } from '../../src/worker/encodePicture';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function createWork(id: string, page: number, name = id, x = 20): ActiveTokenWork {
  const crop = { page, rect: [x, 20, x + 100, 120] as [number, number, number, number] };
  const art = `${page}|${crop.rect.join(',')}`;
  return {
    kind: 'create',
    planned: {
      place: 'library',
      of: { kind: 'token', id },
      art: { kind: 'crop', crop },
      name,
      collectionId: 'c1',
      statblockPath: null,
      made: { art, name, statblockPath: null },
    },
    targetMade: { art, name, statblockPath: null },
    key: `key-${id}`,
  };
}

function renameWork(id: string, page: number, name: string): ActiveTokenWork {
  const crop = { page, rect: [20, 20, 120, 120] as [number, number, number, number] };
  const art = `${page}|${crop.rect.join(',')}`;
  const before: LibraryToken = { of: { kind: 'token', id }, tokenId: `lib-${id}`, imagePath: `${id}.webp`, made: { art, name: 'Old', statblockPath: null } };
  return {
    kind: 'update',
    planned: {
      place: 'library',
      of: { kind: 'token', id },
      art: { kind: 'crop', crop },
      name,
      collectionId: 'c1',
      statblockPath: null,
      made: { art, name, statblockPath: null },
    },
    before,
    targetMade: { art, name, statblockPath: null },
    artChanged: false,
    name,
    statblockPath: null,
    tags: undefined,
    tagging: false,
  };
}

function makeLibrary(handlers: Partial<Pick<TokenLibrary, 'create' | 'update'>> = {}): TokenLibrary {
  let nextId = 1;
  return {
    collections: () => [],
    defaultCollection: () => 'c1',
    newCollection: () => Promise.resolve(null),
    list: () => Promise.resolve([]),
    create: handlers.create ?? ((token) => Promise.resolve({ id: `tok-${nextId++}`, imagePath: `${token.name}.webp` })),
    update: handlers.update ?? ((id) => Promise.resolve({ id, imagePath: `${id}.webp` })),
    remove: () => Promise.resolve(),
    ring: () => null,
  };
}

describe('bulk token import pipeline', () => {
  it('orders non-crop updates first and groups PDF crops by page in first-seen order', () => {
    const work = [
      createWork('a', 4),
      createWork('b', 1),
      renameWork('r1', 9, 'Renamed'),
      createWork('c', 4),
      createWork('d', 1),
    ];
    expect(orderTokenWork(work).map((item) => item.planned.of.id)).toEqual(['r1', 'a', 'c', 'b', 'd']);
  });

  it('batches same-page crops into one microtask per page and pipelines renders ahead of Atlas writes', async () => {
    // 30 tokens spread across 3 pages in interleaved order (10 per page).
    const work = Array.from({ length: 30 }, (_, index) => createWork(`t${index}`, index % 3, `Token ${index}`));
    const pendingByPage = new Map<number, ((picture: TokenPicture) => void)[]>();
    const batches: { readonly page: number; readonly size: number }[] = [];
    let activeRenders = 0;
    let peakRenders = 0;
    let activeAtlas = 0;
    let overlapped = false;

    const artPicture = (art: TokenArt): Promise<TokenPicture> => {
      const page = art.kind === 'crop' ? art.crop.page : -1;
      return new Promise((resolve) => {
        let list = pendingByPage.get(page);
        if (!list) {
          list = [];
          pendingByPage.set(page, list);
          queueMicrotask(() => {
            const grouped = pendingByPage.get(page) ?? [];
            pendingByPage.delete(page);
            batches.push({ page, size: grouped.length });
            activeRenders += grouped.length;
            peakRenders = Math.max(peakRenders, activeRenders);
            if (activeAtlas > 0) overlapped = true;
            setTimeout(() => {
              activeRenders -= grouped.length;
              for (const finish of grouped) finish({ image: new ArrayBuffer(32) });
            }, 8);
          });
        }
        list.push(resolve);
      });
    };

    let atlasLock: Promise<unknown> = Promise.resolve();
    let seq = 0;
    const tokens = makeLibrary({
      create: (token) => {
        const run = atlasLock.then(async () => {
          activeAtlas++;
          if (activeRenders > 0) overlapped = true;
          await new Promise<void>((resolve) => setTimeout(resolve, 4));
          activeAtlas--;
          return { id: `m${++seq}`, imagePath: `${token.name}.webp` };
        });
        atlasLock = run.catch(() => undefined);
        return run;
      },
    });

    const library = new Map<string, LibraryToken>();
    const done: string[] = [];
    const failed: string[] = [];
    let steps = 0;
    await runTokenWork({
      tokens,
      work,
      artPicture,
      library,
      tell: () => undefined,
      pending: () => Promise.resolve(),
      pendingBatch: () => Promise.resolve(),
      tag: null,
      stopped: () => false,
      onDone: (made) => done.push(made.of.id),
      onFailed: (name) => failed.push(name),
      onStep: () => {
        steps++;
        return Promise.resolve();
      },
    });

    expect(failed).toEqual([]);
    expect(done).toHaveLength(30);
    expect(steps).toBe(30);
    expect(batches).toEqual([{ page: 0, size: 10 }, { page: 1, size: 10 }, { page: 2, size: 10 }]);
    expect(peakRenders).toBeLessThanOrEqual(TOKEN_PREFETCH);
    expect(overlapped).toBe(true);
  });

  it('cancels promptly via AbortSignal without creating queued tokens or leaking rejections', async () => {
    const controller = new AbortController();
    const work = Array.from({ length: 24 }, (_, index) => createWork(`c${index}`, index, `Cancel ${index}`));
    const pendingRenders: (() => void)[] = [];
    let renderCalls = 0;
    let createCalls = 0;
    let flushes = 0;

    const artPicture = (): Promise<TokenPicture> => {
      renderCalls++;
      if (renderCalls <= 2) return Promise.resolve({ image: new ArrayBuffer(16) });
      return new Promise((_resolve, reject) => {
        pendingRenders.push(() => reject(new Error('worker disposed')));
      });
    };

    const tokens = makeLibrary({
      create: async (token) => {
        createCalls++;
        if (createCalls === 2) controller.abort();
        return { id: `id-${createCalls}`, imagePath: `${token.name}.webp` };
      },
    });

    const library = new Map<string, LibraryToken>();
    const done: string[] = [];
    await runTokenWork({
      tokens,
      work,
      artPicture,
      library,
      tell: () => { flushes++; },
      pending: () => Promise.resolve(),
      pendingBatch: () => Promise.resolve(),
      tag: null,
      stopped: () => controller.signal.aborted,
      signal: controller.signal,
      onDone: (made) => done.push(made.of.id),
      onFailed: () => undefined,
      onStep: () => Promise.resolve(),
    });

    // Rejecting still-in-flight renders after cancel must not cause unhandled rejections.
    for (const reject of pendingRenders) reject();
    await new Promise<void>((resolve) => setTimeout(resolve, 0));

    expect(done).toHaveLength(2);
    expect(createCalls).toBe(2);
    expect(renderCalls).toBeLessThanOrEqual(2 + TOKEN_PREFETCH);
    expect(renderCalls).toBeLessThan(work.length);
    expect(flushes).toBe(1);
    expect(library.size).toBe(2);
  });

  it('isolates render failures and Atlas write failures so sibling tokens still succeed', async () => {
    const work = [
      createWork('ok1', 0, 'Ok 1'),
      createWork('bad-render', 0, 'Bad Render'),
      createWork('bad-atlas', 0, 'Bad Atlas'),
      createWork('ok2', 0, 'Ok 2'),
    ];
    const artPicture = (art: TokenArt): Promise<TokenPicture> => {
      if (art.kind === 'crop' && art.crop.rect[0] === 20) return Promise.resolve({ image: new ArrayBuffer(16) });
      return Promise.reject(new Error('crop failed'));
    };
    work[1] = createWork('bad-render', 0, 'Bad Render', 99);
    const tokens = makeLibrary({
      create: async (token) => {
        if (token.name === 'Bad Atlas') throw new Error('disk full');
        return { id: `id-${token.name}`, imagePath: `${token.name}.webp` };
      },
    });

    const done: string[] = [];
    const failed: string[] = [];
    let steps = 0;
    await runTokenWork({
      tokens,
      work,
      artPicture,
      library: new Map(),
      tell: () => undefined,
      pending: () => Promise.resolve(),
      pendingBatch: () => Promise.resolve(),
      tag: null,
      stopped: () => false,
      onDone: (made) => done.push(made.made.name),
      onFailed: (name) => failed.push(name),
      onStep: () => {
        steps++;
        return Promise.resolve();
      },
    });

    expect(done.sort()).toEqual(['Ok 1', 'Ok 2']);
    expect(failed.sort()).toEqual(['Bad Atlas', 'Bad Render']);
    expect(steps).toBe(4);
  });

  it('serializes same-name creates in deterministic order even when later pages finish rendering first', async () => {
    // More duplicates than TOKEN_CONCURRENCY so out-of-order arrivals would deadlock naive consumer blocking.
    const count = TOKEN_CONCURRENCY + 3;
    const work = Array.from({ length: count }, (_, index) => createWork(`g${index}`, index, 'Guard', 10 + index * 10));
    const createdOrder: number[] = [];
    const artPicture = (art: TokenArt): Promise<TokenPicture> => {
      const page = art.kind === 'crop' ? art.crop.page : 0;
      // Later pages resolve faster than earlier pages.
      const delayMs = (count - page) * 4;
      const bytes = new Uint8Array([page]);
      return new Promise((resolve) => setTimeout(() => resolve({ image: bytes.buffer }), delayMs));
    };
    const tokens = makeLibrary({
      create: async (token) => {
        createdOrder.push(new Uint8Array(token.image)[0] ?? -1);
        return { id: `g-${createdOrder.length}`, imagePath: 'g.webp' };
      },
    });

    await runTokenWork({
      tokens,
      work,
      artPicture,
      library: new Map(),
      tell: () => undefined,
      pending: () => Promise.resolve(),
      pendingBatch: () => Promise.resolve(),
      tag: null,
      stopped: () => false,
      onDone: () => undefined,
      onFailed: () => undefined,
      onStep: () => Promise.resolve(),
    });

    expect(createdOrder).toEqual(Array.from({ length: count }, (_, index) => index));
  });
});

describe('worker picture encoding', () => {
  it('reuses a bounded OffscreenCanvas pool, clears reused surfaces on edge crops, and falls back to PNG', async () => {
    let allocated = 0;
    let clears = 0;
    const requestedTypes: (string | undefined)[] = [];
    let failWebp = false;

    vi.stubGlobal('ImageData', class {
      constructor(readonly data: Uint8ClampedArray, readonly width: number, readonly height: number) {}
    });
    vi.stubGlobal('OffscreenCanvas', class {
      constructor(public width: number, public height: number) {
        allocated++;
      }

      getContext(): object {
        return {
          clearRect: () => { clears++; },
          putImageData: () => undefined,
        };
      }

      convertToBlob(options?: { readonly type?: string }): Promise<Blob> {
        requestedTypes.push(options?.type);
        if (failWebp && options?.type === 'image/webp') return Promise.reject(new Error('no webp'));
        return Promise.resolve({ arrayBuffer: () => Promise.resolve(new Uint8Array([1, 2, 3, 4]).buffer) } as Blob);
      }
    });

    const fullImage = { width: 500, height: 500, rgba: new Uint8ClampedArray(500 * 500 * 4) };
    const fullSpec = { rect: [0, 0, 100, 100] as [number, number, number, number], scale: 5, width: 500, height: 500, x: 0, y: 0 };
    for (let i = 0; i < 12; i++) await encodeRenderedPicture(fullImage, fullSpec);
    expect(allocated).toBe(1);
    expect(clears).toBe(0);
    expect(requestedTypes.every((type) => type === 'image/webp')).toBe(true);

    // An edge-clipped crop reusing the same 500x500 canvas must clear stale border pixels first.
    const edgeImage = { width: 420, height: 500, rgba: new Uint8ClampedArray(420 * 500 * 4) };
    const edgeSpec = { rect: [0, 0, 84, 100] as [number, number, number, number], scale: 5, width: 500, height: 500, x: 80, y: 0 };
    await encodeRenderedPicture(edgeImage, edgeSpec);
    expect(allocated).toBe(1);
    expect(clears).toBe(1);

    // Fallback to PNG when WebP encoding rejects.
    failWebp = true;
    requestedTypes.length = 0;
    const pngFallback = await encodeRenderedPicture(fullImage, fullSpec);
    expect(pngFallback.byteLength).toBe(4);
    expect(requestedTypes).toEqual(['image/webp', 'image/png']);
  });
});
