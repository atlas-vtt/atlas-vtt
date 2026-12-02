// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TextureCache, type TextureCacheOptions } from '../../src/app/pixi/token-renderer/TextureCache';
import type { App } from 'obsidian';
import { createInMemoryApp } from '../mocks/inMemoryVault';
import { stubJsdomGraphics } from '../mocks/jsdomGraphics';

const GOBLIN = 'tokens/goblin.png';
const ORC = 'tokens/orc.png';

function createVault(options?: TextureCacheOptions): { cache: TextureCache; vault: App['vault'] } {
  const { app } = createInMemoryApp({ files: { [GOBLIN]: 'goblin-bytes', [ORC]: 'orc-bytes' } });
  return { cache: new TextureCache(app, options), vault: app.vault };
}

function createCache(options?: TextureCacheOptions): TextureCache {
  return createVault(options).cache;
}

describe('TextureCache holds', () => {
  let restoreGraphics: () => void;
  beforeEach(() => {
    restoreGraphics = stubJsdomGraphics();
  });
  afterEach(() => restoreGraphics());

  it('shares one texture between every hold on an image', async () => {
    const cache = createCache();

    const first = await cache.hold(GOBLIN).texture;
    const second = await cache.hold(GOBLIN).texture;

    expect(second).toBe(first);
  });

  it('never destroys held art, even when the scene does not list it', async () => {
    const cache = createCache();
    const goblin = await cache.hold(GOBLIN).texture;

    cache.evictUnused([]);

    expect(goblin.destroyed).toBe(false);
    expect(goblin.source).not.toBeNull();
  });

  it('destroys art once its last hold is dropped, unless the scene keeps it', async () => {
    const cache = createCache();
    const goblinHold = cache.hold(GOBLIN);
    const goblin = await goblinHold.texture;
    const orcHolds = [cache.hold(ORC), cache.hold(ORC)];
    const orc = await orcHolds[0]!.texture;

    goblinHold.release();
    orcHolds[0]!.release();
    cache.evictUnused([]);

    expect(goblin.destroyed).toBe(true);
    expect(orc.destroyed).toBe(false);

    orcHolds[1]!.release();
    cache.evictUnused([ORC]);
    expect(orc.destroyed).toBe(false);

    cache.evictUnused([]);
    expect(orc.destroyed).toBe(true);
  });

  it('counts a hold released twice once', async () => {
    const cache = createCache();
    const first = cache.hold(GOBLIN);
    const second = cache.hold(GOBLIN);
    const goblin = await first.texture;

    first.release();
    first.release();
    cache.evictUnused([]);

    expect(goblin.destroyed).toBe(false);
    second.release();
    cache.evictUnused([]);
    expect(goblin.destroyed).toBe(true);
  });

  it('holds art from the moment it is requested, so an eviction during the load cannot destroy it', async () => {
    const cache = createCache();

    const loading = cache.hold(GOBLIN).texture;
    cache.evictUnused([]);
    const goblin = await loading;
    cache.evictUnused([]);

    expect(goblin.destroyed).toBe(false);
  });

  it('reads a file once for every hold that asks while it loads', async () => {
    const { cache, vault } = createVault();
    const reads = vi.spyOn(vault, 'readBinary');

    const textures = await Promise.all([cache.hold(GOBLIN).texture, cache.hold(GOBLIN).texture, cache.hold(GOBLIN).texture]);

    expect(new Set(textures).size).toBe(1);
    expect(reads).toHaveBeenCalledTimes(1);
  });

  it('decodes an image again after its art was evicted', async () => {
    const cache = createCache();
    const hold = cache.hold(GOBLIN);
    const before = await hold.texture;
    hold.release();
    cache.evictUnused([]);

    const after = await cache.hold(GOBLIN).texture;

    expect(after).not.toBe(before);
    expect(after.destroyed).toBe(false);
  });

  it('reloads changed art into a new texture that every holder gets before the old one is destroyed', async () => {
    const cache = createCache();
    const before = await cache.hold(GOBLIN).texture;
    const shown: unknown[] = [];

    expect(await cache.reload(GOBLIN, (texture) => shown.push(texture))).toBe(true);

    const after = await cache.hold(GOBLIN).texture;
    expect(shown).toEqual([after]);
    expect(after).not.toBe(before);
    expect(before.destroyed).toBe(true);
    expect(after.destroyed).toBe(false);
  });

  it('does not reload art it never loaded', async () => {
    const cache = createCache();
    expect(await cache.reload(ORC, () => undefined)).toBe(false);
  });

  it('keeps the newest content when a file changes twice before the first reload finished', async () => {
    const { cache, vault } = createVault();
    await cache.hold(GOBLIN).texture;
    const reads: Array<(bytes: ArrayBuffer) => void> = [];
    vi.spyOn(vault, 'readBinary').mockImplementation(() => new Promise((resolve) => reads.push(resolve)));
    const shown: unknown[] = [];
    const older = cache.reload(GOBLIN, (texture) => shown.push(texture));
    const newer = cache.reload(GOBLIN, (texture) => shown.push(texture));
    await vi.waitFor(() => expect(reads).toHaveLength(2));

    reads[0]!(new ArrayBuffer(8));
    expect(await older).toBe(false);
    reads[1]!(new ArrayBuffer(8));
    expect(await newer).toBe(true);
    expect(shown).toEqual([await cache.hold(GOBLIN).texture]);
  });

  it('keeps the current art when the changed file cannot be read', async () => {
    const { cache, vault } = createVault();
    const before = await cache.hold(GOBLIN).texture;
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(vault, 'readBinary').mockRejectedValue(new Error('The file is being written.'));
    expect(await cache.reload(GOBLIN, () => undefined)).toBe(false);
    expect(await cache.hold(GOBLIN).texture).toBe(before);
    expect(before.destroyed).toBe(false);
  });
});

describe('TextureCache GPU lifetime', () => {
  let restoreGraphics: () => void;
  beforeEach(() => {
    restoreGraphics = stubJsdomGraphics();
  });
  afterEach(() => restoreGraphics());

  it('keeps held art out of PIXI\'s garbage collection and lets it go once no token holds it', async () => {
    const cache = createCache({ idleArtOnGpu: false });
    const first = cache.hold(GOBLIN);
    const second = cache.hold(GOBLIN);
    const goblin = await first.texture;
    await second.texture;
    expect(goblin.source.autoGarbageCollect).toBe(false);

    first.release();
    expect(goblin.source.autoGarbageCollect).toBe(false);
    second.release();
    expect(goblin.source.autoGarbageCollect).toBe(true);

    await cache.hold(GOBLIN).texture;
    expect(goblin.source.autoGarbageCollect).toBe(false);
  });

  it('keeps art no token holds on the GPU until it is evicted where the device keeps idle art', async () => {
    const cache = createCache({ idleArtOnGpu: true });
    const hold = cache.hold(GOBLIN);
    const goblin = await hold.texture;
    hold.release();
    expect(goblin.source.autoGarbageCollect).toBe(false);

    cache.evictUnused([]);
    expect(goblin.destroyed).toBe(true);
  });

  it('gives reloaded art the lifetime of the art it replaces', async () => {
    const cache = createCache({ idleArtOnGpu: false });
    await cache.hold(GOBLIN).texture;
    let shown: { source: { autoGarbageCollect: boolean } } | null = null;
    await cache.reload(GOBLIN, (texture) => { shown = texture; });
    expect(shown!.source.autoGarbageCollect).toBe(false);
  });
});
