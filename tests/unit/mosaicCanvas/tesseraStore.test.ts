import { describe, expect, it } from 'vitest';
import { MemoryTesseraBackend } from '../../../src/app/pixi/mosaicCanvas/memoryTesseraBackend';
import { TESSERA_SPEC, type TesseraRef } from '../../../src/app/pixi/mosaicCanvas/pyramid';
import { TESSERA_BUILD } from '../../../src/app/pixi/mosaicCanvas/tesseraStore';
import { manifestEncoding, tesseraRecipe } from '../../../src/app/pixi/mosaicCanvas/pyramidManifest';
import {
  TESSERA_CACHE_MAX_BYTES,
  TesseraStore,
  tesseraCacheBudget,
  type PyramidSpec,
  type StoredTessera,
} from '../../../src/app/pixi/mosaicCanvas/tesseraStore';

const GIB = 1024 ** 3;

interface Harness {
  store: TesseraStore;
  backend: MemoryTesseraBackend;
  clock: { time: number };
}

function harness(quota: number | null = null, format?: 'webp' | 'png', backend = new MemoryTesseraBackend()): Harness {
  const clock = { time: 1000 };
  const store = new TesseraStore({ backend, estimateQuota: () => Promise.resolve(quota), now: () => clock.time, ...(format && { format: () => Promise.resolve(format) }) });
  return { store, backend, clock };
}

function source(hash: string): PyramidSpec {
  return { hash, width: 2000, height: 1000, decodedScale: 1 };
}

function tessera(level: number, col: number, row: number, size: number): StoredTessera {
  const ref: TesseraRef = { level, col, row };
  return { ref, bytes: new Blob([new Uint8Array(size)]) };
}

async function completePyramid(h: Harness, hash: string, bytes: number, lastUsed: number): Promise<void> {
  h.clock.time = lastUsed;
  await h.store.beginPyramid(source(hash));
  await h.store.writeTesserae(hash, [tessera(0, 0, 0, bytes)]);
  await h.backend.putManifest({ ...(await h.backend.getManifest(hash))!, complete: true });
}

describe('TesseraStore', () => {
  it('maps a path, size and modification time to a hash', async () => {
    const { store, backend } = harness();
    expect(await store.lookupIdentity('maps/a.webp', 10, 5)).toBeNull();
    await store.rememberIdentity('maps/a.webp', 10, 5, 'abc');
    expect(await store.lookupIdentity('maps/a.webp', 10, 5)).toBe('abc');
    expect(await store.lookupIdentity('maps/a.webp', 11, 5)).toBeNull();
    expect(await backend.getIdentity('maps/a.webp')).toEqual({ path: 'maps/a.webp', size: 10, mtime: 5, hash: 'abc' });
  });

  it('treats a manifest of another spec as absent and deletes its pyramid', async () => {
    const { store, backend } = harness();
    await backend.putManifest({ ...source('old'), spec: TESSERA_SPEC + 1, complete: true, bytes: 4, lastUsed: 0 });
    await backend.writeTesserae('old', [tessera(0, 0, 0, 4)], (stored) => stored);
    expect(await store.readManifest('old')).toBeNull();
    expect(await backend.getManifest('old')).toBeNull();
    expect((await backend.hasTesserae('old')).size).toBe(0);
  });

  it('treats a manifest of another build, or one from before builds were recorded, as absent and deletes its pyramid', async () => {
    const { store, backend } = harness();
    for (const build of [undefined, 1, TESSERA_BUILD + 1]) {
      await backend.putManifest({ ...source('old'), spec: TESSERA_SPEC, build, complete: true, bytes: 4, lastUsed: 0 });
      await backend.writeTesserae('old', [tessera(0, 0, 0, 4)], (stored) => stored);
      expect(await store.readManifest('old')).toBeNull();
      expect((await backend.hasTesserae('old')).size).toBe(0);
    }
  });

  it('records a pyramid of WebP tesserae as every version did: spec and build, no encoding', async () => {
    for (const format of [undefined, 'webp'] as const) {
      const { store, backend } = harness(null, format);
      await store.beginPyramid(source('h'));
      const { lastUsed: _lastUsed, ...recipe } = (await backend.getManifest('h'))!;
      expect(recipe).toEqual({ hash: 'h', width: 2000, height: 1000, decodedScale: 1, spec: 2, build: 2, complete: false, bytes: 0 });
      expect(manifestEncoding('webp')).toEqual({});
    }
    expect(tesseraRecipe('webp')).toBe('2.2');
  });

  it('records the encoding of a pyramid of PNG tesserae, made where WebP cannot be encoded', async () => {
    const { store, backend } = harness(null, 'png');
    await store.beginPyramid(source('h'));
    expect(await backend.getManifest('h')).toMatchObject({ spec: 2, build: 2, encoding: 'png' });
    expect(manifestEncoding('png')).toEqual({ encoding: 'png' });
    expect(tesseraRecipe('png')).toBe('2.2.png');
    expect(await store.writeTesserae('h', [tessera(0, 0, 0, 8)])).toBe(true);
    expect(await store.markComplete('h')).toBe(true);
    expect(await store.readManifest('h')).toMatchObject({ complete: true, bytes: 8, encoding: 'png' });
  });

  it.each([['png', 'webp'], ['webp', 'png']] as const)('rebuilds a pyramid of %s tesserae on a device that encodes %s: it reads as absent and takes no further tessera', async (cached, device) => {
    const backend = new MemoryTesseraBackend();
    const before = harness(null, cached, backend);
    await before.store.beginPyramid(source('h'));
    await before.store.writeTesserae('h', [tessera(0, 0, 0, 8)]);
    await before.store.markComplete('h');

    const { store } = harness(null, device, backend);
    expect(await store.writeTesserae('h', [tessera(0, 1, 0, 8)])).toBe(false);
    expect(await store.markComplete('h')).toBe(false);
    expect(await store.readManifest('h')).toBeNull();
    expect((await backend.hasTesserae('h')).size).toBe(0);
    const begun = await store.beginPyramid(source('h'));
    expect(begun).toMatchObject({ complete: false, bytes: 0 });
    expect(begun.encoding).toBe(device === 'png' ? 'png' : undefined);
  });

  it('starts an empty incomplete pyramid and accumulates the bytes of each batch', async () => {
    const { store, clock } = harness();
    const begun = await store.beginPyramid(source('h'));
    expect(begun).toMatchObject({ hash: 'h', spec: TESSERA_SPEC, build: TESSERA_BUILD, complete: false, bytes: 0, lastUsed: 1000 });
    clock.time = 2000;
    expect(await store.writeTesserae('h', [tessera(1, 0, 0, 10), tessera(1, 1, 0, 20)])).toBe(true);
    expect(await store.writeTesserae('h', [tessera(0, 0, 0, 5)])).toBe(true);
    const manifest = await store.readManifest('h');
    expect(manifest).toMatchObject({ bytes: 35, complete: false, lastUsed: 2000 });
    expect((await store.getTessera('h', { level: 1, col: 1, row: 0 }))?.size).toBe(20);
  });

  it('keeps every byte when batches are written concurrently', async () => {
    const { store } = harness();
    await store.beginPyramid(source('h'));
    await Promise.all([1, 2, 3, 4].map((n) => store.writeTesserae('h', [tessera(0, n, 0, n)])));
    expect((await store.readManifest('h'))?.bytes).toBe(10);
  });

  it('marks a pyramid complete only on request', async () => {
    const { store } = harness();
    await store.beginPyramid(source('h'));
    await store.writeTesserae('h', [tessera(0, 0, 0, 1)]);
    expect((await store.readManifest('h'))?.complete).toBe(false);
    expect(await store.markComplete('h')).toBe(true);
    expect((await store.readManifest('h'))?.complete).toBe(true);
  });

  it('resumes an incomplete pyramid with the tesserae it already holds', async () => {
    const { store } = harness();
    await store.beginPyramid(source('h'));
    await store.writeTesserae('h', [tessera(2, 0, 0, 3), tessera(1, 1, 0, 4)]);
    const resumed = await store.beginPyramid(source('h'));
    expect(resumed).toMatchObject({ complete: false, bytes: 7 });
    expect(await store.existingTesserae('h')).toEqual(new Set(['2/0/0', '1/1/0']));
  });

  it('starts over when the stored pyramid was built from another decoded size', async () => {
    const { store } = harness();
    await store.beginPyramid(source('h'));
    await store.writeTesserae('h', [tessera(0, 0, 0, 3)]);
    const rebuilt = await store.beginPyramid({ ...source('h'), decodedScale: 2 });
    expect(rebuilt).toMatchObject({ bytes: 0, decodedScale: 2 });
    expect((await store.existingTesserae('h')).size).toBe(0);
  });

  it('writes nothing for a pyramid that is gone', async () => {
    const { store, backend } = harness();
    expect(await store.writeTesserae('missing', [tessera(0, 0, 0, 1)])).toBe(false);
    expect(await store.markComplete('missing')).toBe(false);
    expect((await backend.hasTesserae('missing')).size).toBe(0);
  });

  it('records a use with touch', async () => {
    const { store, clock } = harness();
    await store.beginPyramid(source('h'));
    clock.time = 5000;
    await store.touch('h');
    expect((await store.readManifest('h'))?.lastUsed).toBe(5000);
    await store.touch('missing');
    expect(await store.readManifest('missing')).toBeNull();
  });

  it('budgets the smaller of 4 GiB and a tenth of the quota', () => {
    expect(tesseraCacheBudget(null)).toBe(TESSERA_CACHE_MAX_BYTES);
    expect(tesseraCacheBudget(0)).toBe(TESSERA_CACHE_MAX_BYTES);
    expect(tesseraCacheBudget(100 * GIB)).toBe(4 * GIB);
    expect(tesseraCacheBudget(10_000)).toBe(1000);
  });

  it('budgets within the limits of its device where it is told them, a tablet\'s 512 MiB and a twentieth of the quota', async () => {
    const limits = { maxBytes: 512 * 1024 ** 2, quotaShare: 0.05 };
    expect(tesseraCacheBudget(null, limits)).toBe(512 * 1024 ** 2);
    expect(tesseraCacheBudget(100 * GIB, limits)).toBe(512 * 1024 ** 2);
    expect(tesseraCacheBudget(10_000, limits)).toBe(500);
    const store = new TesseraStore({ backend: new MemoryTesseraBackend(), estimateQuota: () => Promise.resolve(2 * GIB), cacheLimits: limits });
    expect(await store.budget()).toBe(Math.floor(2 * GIB * 0.05));
  });

  it('reads the budget as 4 GiB when the quota cannot be estimated', async () => {
    const store = new TesseraStore({ backend: new MemoryTesseraBackend(), estimateQuota: () => Promise.reject(new Error('no')) });
    expect(await store.budget()).toBe(TESSERA_CACHE_MAX_BYTES);
  });

  it('evicts whole pyramids, least recently used first, until the cache fits', async () => {
    const h = harness(500);
    await completePyramid(h, 'a', 40, 1);
    await completePyramid(h, 'b', 40, 3);
    await completePyramid(h, 'c', 40, 2);
    expect(await h.store.totalBytes()).toBe(120);
    expect(await h.store.evict()).toEqual(['a', 'c']);
    expect(await h.store.totalBytes()).toBe(40);
    expect((await h.backend.hasTesserae('a')).size).toBe(0);
    expect(await h.store.readManifest('b')).not.toBeNull();
  });

  it('never evicts a pinned pyramid, and pins are counted', async () => {
    const h = harness(500);
    await completePyramid(h, 'old', 40, 1);
    await completePyramid(h, 'new', 40, 2);
    h.store.pin('old');
    h.store.pin('old');
    h.store.pin('new');
    expect(await h.store.evict()).toEqual([]);
    h.store.unpin('old');
    expect(h.store.isPinned('old')).toBe(true);
    expect(await h.store.evict()).toEqual([]);
    h.store.unpin('old');
    expect(h.store.isPinned('old')).toBe(false);
    expect(await h.store.evict()).toEqual(['old']);
  });

  it('evicts once a build completes, keeping the pinned build', async () => {
    const h = harness(500);
    await completePyramid(h, 'old', 30, 1);
    h.clock.time = 10;
    h.store.pin('built');
    await h.store.beginPyramid(source('built'));
    await h.store.writeTesserae('built', [tessera(0, 0, 0, 40)]);
    expect(await h.store.totalBytes()).toBe(70);
    await h.store.markComplete('built');
    expect(await h.store.readManifest('old')).toBeNull();
    expect(await h.store.readManifest('built')).toMatchObject({ complete: true, bytes: 40 });
  });

  it('clears pyramids and identities when nothing is pinned, and a lost build stops writing', async () => {
    const { store, backend } = harness();
    await store.rememberIdentity('a.png', 1, 1, 'h');
    await store.beginPyramid(source('h'));
    await store.writeTesserae('h', [tessera(0, 0, 0, 8)]);
    expect(await store.clear()).toBe(0);
    expect(await store.totalBytes()).toBe(0);
    expect(await store.lookupIdentity('a.png', 1, 1)).toBeNull();
    expect(await store.writeTesserae('h', [tessera(0, 1, 0, 8)])).toBe(false);
    expect((await backend.hasTesserae('h')).size).toBe(0);
  });

  it('keeps pinned pyramids when clearing and reports what they take', async () => {
    const h = harness();
    await completePyramid(h, 'open', 30, 1);
    await completePyramid(h, 'closed', 50, 2);
    await h.store.rememberIdentity('open.png', 1, 1, 'open');
    h.store.pin('open');
    expect(await h.store.clear()).toBe(30);
    expect(await h.store.readManifest('open')).toMatchObject({ complete: true, bytes: 30 });
    expect(await h.store.readManifest('closed')).toBeNull();
    expect((await h.backend.hasTesserae('closed')).size).toBe(0);
    expect(await h.store.lookupIdentity('open.png', 1, 1)).toBe('open');
    expect(await h.store.writeTesserae('open', [tessera(0, 1, 0, 5)])).toBe(true);
  });

  it('keeps one identity per path, the latest', async () => {
    const { store } = harness();
    await store.rememberIdentity('maps/a.webp', 10, 5, 'first');
    await store.rememberIdentity('maps/a.webp', 12, 6, 'edited');

    expect(await store.lookupIdentity('maps/a.webp', 10, 5)).toBeNull();
    expect(await store.lookupIdentity('maps/a.webp', 12, 6)).toBe('edited');
  });

  it('drops the identities of the pyramids it evicts or clears, and keeps those of pinned ones', async () => {
    // A quota of 1000 gives a budget of 100.
    const h = harness(1000);
    await completePyramid(h, 'old', 80, 1);
    await completePyramid(h, 'kept', 60, 2);
    await h.store.rememberIdentity('old.png', 1, 1, 'old');
    await h.store.rememberIdentity('kept.png', 1, 1, 'kept');
    await h.store.rememberIdentity('opening.png', 1, 1, 'opening');
    h.store.pin('opening');

    expect(await h.store.evict()).toEqual(['old']);
    expect(await h.store.lookupIdentity('old.png', 1, 1)).toBeNull();
    expect(await h.store.lookupIdentity('kept.png', 1, 1)).toBe('kept');
    expect(await h.store.lookupIdentity('opening.png', 1, 1)).toBe('opening');

    expect(await h.store.clear()).toBe(0);
    expect(await h.store.lookupIdentity('kept.png', 1, 1)).toBeNull();
    expect(await h.store.lookupIdentity('opening.png', 1, 1)).toBe('opening');
  });

  it('never leaves tesserae the manifest does not count when the worker dies between writes', async () => {
    const h = harness();
    await h.store.beginPyramid(source('a'));
    // The backend's first write of the batch lands; the worker dies before anything else is written.
    let writes = 0;
    const dies = <T>(write: () => Promise<T>): Promise<T> => (++writes > 1 ? Promise.reject(new Error('worker died')) : write());
    const backend = h.backend as unknown as Record<string, (...args: never[]) => Promise<unknown>>;
    for (const name of ['putTesserae', 'putManifest', 'writeTesserae'] as const) {
      const original = backend[name]?.bind(h.backend);
      if (original) backend[name] = (...args: never[]) => dies(() => original(...args));
    }

    await h.store.writeTesserae('a', [tessera(0, 0, 0, 7), tessera(0, 1, 0, 9)]).catch(() => false);

    const stored = (await h.backend.hasTesserae('a')).size;
    const counted = (await h.backend.getManifest('a'))!.bytes;
    expect({ stored, counted }).toEqual({ stored: 2, counted: 16 });
  });
});
