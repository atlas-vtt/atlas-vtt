// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Texture, Ticker, VideoSource, type Application } from 'pixi.js';
import type { App, TFile } from 'obsidian';
import { TextureCache } from '../../src/app/pixi/token-renderer/TextureCache';
import type { OpenedVideo } from '../../src/app/pixi/video/videoElement';
import type { MapVideoMode } from '../../src/app/pixi/mosaicCanvas/video/mapVideoPlayback';
import { createInMemoryApp } from '../mocks/inMemoryVault';
import { stubJsdomGraphics } from '../mocks/jsdomGraphics';

/** Every video the view made, as `openVideoElement` would: jsdom plays none, so each is a loaded element that counts its releases. */
const made = vi.hoisted(() => [] as Array<OpenedVideo & { released: number }>);
vi.mock('../../src/app/pixi/video/videoElement', () => ({
  openVideoElement: async (doc: Document): Promise<OpenedVideo> => {
    const element = doc.createElement('video');
    Object.defineProperty(element, 'videoWidth', { value: 64 });
    Object.defineProperty(element, 'videoHeight', { value: 64 });
    const video = { element, released: 0, release: (): void => { video.released++; } };
    made.push(video);
    return video;
  },
}));

const WISP = 'tokens/wisp.webm';
const GHOST = 'tokens/ghost.webm';
const SHADE = 'tokens/shade.webm';
const DRAGON = 'tokens/dragon.webm';
/** Room for the small videos, not the dragon's. */
const BUDGET = { tokenVideoBytes: 20, tokenVideosPlaying: 2 };

/** A view whose renderer draws textures up to 4096 px a side, on a ticker that never runs. */
function view(): Application {
  const gl = { MAX_TEXTURE_SIZE: 0x0d33, isContextLost: (): boolean => false, getParameter: (): number => 4096 };
  return { canvas: document.createElement('canvas'), renderer: { name: 'webgl', gl }, ticker: new Ticker() } as unknown as Application;
}

/** A cache of a view that plays what moves on its map, unless it is told `mode`, and the vault it reads. */
function createVaultCache(mode: MapVideoMode | null = 'play'): { cache: TextureCache; vault: App['vault'] } {
  const files = { [WISP]: 'webm-bytes', [GHOST]: 'webm-bytes', [SHADE]: 'webm-bytes', [DRAGON]: 'webm-bytes of a very long video' };
  const { app } = createInMemoryApp({ files });
  const cache = new TextureCache(app, { idleArtOnGpu: true, videos: BUDGET });
  cache.setPixiApp(view());
  if (mode) cache.setMode(mode);
  return { cache, vault: app.vault };
}

function createCache(mode: MapVideoMode | null = 'play'): TextureCache {
  return createVaultCache(mode).cache;
}

/** Writes new bytes over the file at `path`, as an edit outside Atlas does. */
async function change(vault: App['vault'], path: string): Promise<void> {
  await vault.modifyBinary(vault.getAbstractFileByPath(path) as TFile, new TextEncoder().encode('other webm-bytes').buffer);
}

const playing = (index = 0): boolean => made[index]?.element.paused === false;

describe('token videos in the art cache', () => {
  let restoreGraphics: () => void;
  beforeEach(() => {
    restoreGraphics = stubJsdomGraphics();
    made.length = 0;
    // jsdom plays nothing: a play starts the element, a pause stops it.
    vi.spyOn(HTMLMediaElement.prototype, 'paused', 'get').mockImplementation(function (this: HTMLMediaElement) {
      return (this as HTMLMediaElement & { playingNow?: boolean }).playingNow !== true;
    });
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (this: HTMLMediaElement) {
      (this as HTMLMediaElement & { playingNow?: boolean }).playingNow = true;
      return Promise.resolve();
    });
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(function (this: HTMLMediaElement) {
      (this as HTMLMediaElement & { playingNow?: boolean }).playingNow = false;
    });
    Object.assign(HTMLVideoElement.prototype, { requestVideoFrameCallback: () => 1, cancelVideoFrameCallback: () => undefined });
  });
  afterEach(() => {
    restoreGraphics();
    vi.restoreAllMocks();
  });

  it('gives every token of one file the same video and texture', async () => {
    const cache = createCache();

    const textures = await Promise.all(Array.from({ length: 150 }, () => cache.hold(WISP).texture));

    expect(made).toHaveLength(1);
    expect(new Set(textures).size).toBe(1);
    expect(new Set(textures.map((texture) => texture.source)).size).toBe(1);
  });

  it('keeps the video while a token holds it or the scene lists it, and frees it after', async () => {
    const cache = createCache();
    const holds = [cache.hold(WISP), cache.hold(WISP)];
    const texture = await holds[0]!.texture;
    await holds[1]!.texture;

    holds[0]!.release();
    cache.evictUnused([]);
    expect(made[0]!.released).toBe(0);

    holds[1]!.release();
    cache.evictUnused([WISP]);
    expect(made[0]!.released).toBe(0);

    cache.evictUnused([]);
    expect(made[0]!.released).toBe(1);
    expect(texture.destroyed).toBe(true);
  });

  it('frees every video when the cache is destroyed, also one tokens still hold', async () => {
    const cache = createCache();
    await cache.hold(WISP).texture;
    await cache.hold(GHOST).texture;

    cache.destroyAll();

    expect(made.map((video) => video.released)).toEqual([1, 1]);
  });

  it('plays while a token that shows it is seen, and pauses once none is', async () => {
    const cache = createCache();
    const first = cache.hold(WISP);
    const second = cache.hold(WISP);
    await Promise.all([first.texture, second.texture]);
    expect(playing()).toBe(true);

    first.setSeen(false);
    expect(playing()).toBe(true);
    second.setSeen(false);
    expect(playing()).toBe(false);

    second.setSeen(true);
    expect(playing()).toBe(true);
    second.release();
    expect(playing()).toBe(false);
  });

  it('shows the first frame until the view plays what moves on its map', async () => {
    const cache = createCache(null);
    await cache.hold(WISP).texture;

    expect(made).toHaveLength(1);
    expect(playing()).toBe(false);
  });

  it('plays only in play mode: a paused view or one with animation off holds the frame shown', async () => {
    const cache = createCache('pause');
    await cache.hold(WISP).texture;
    expect(playing()).toBe(false);

    cache.setMode('play');
    expect(playing()).toBe(true);
    cache.setMode('poster');
    expect(playing()).toBe(false);
    cache.setMode('pause');
    expect(playing()).toBe(false);
  });

  it('plays as many distinct videos at once as the budget holds, the first loaded first', async () => {
    const cache = createCache();
    const wisp = cache.hold(WISP);
    await wisp.texture;
    await cache.hold(GHOST).texture;
    await cache.hold(SHADE).texture;
    await cache.hold(SHADE).texture;
    expect([playing(0), playing(1), playing(2)]).toEqual([true, true, false]);

    wisp.setSeen(false);
    expect([playing(0), playing(1), playing(2)]).toEqual([false, true, true]);
    wisp.setSeen(true);
    expect([playing(0), playing(1), playing(2)]).toEqual([true, true, false]);
    wisp.release();
    expect([playing(0), playing(1), playing(2)]).toEqual([false, true, true]);
  });

  it('shows the first frame of a video larger than a token video may be, and holds no video for it', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const cache = createCache();

    const texture = await cache.hold(DRAGON).texture;

    expect(texture.source).not.toBeInstanceOf(VideoSource);
    expect(texture).not.toBe(Texture.EMPTY);
    // The one video made was the poster's, let go of once its frame was taken.
    expect(made.map((video) => video.released)).toEqual([1]);
  });

  it('remembers a token unseen before its video was ready', async () => {
    const cache = createCache();
    const hold = cache.hold(WISP);
    hold.setSeen(false);
    await hold.texture;

    expect(made).toHaveLength(1);
    expect(playing()).toBe(false);
  });

  it('follows its changed file: every token shows the new video, the old one is freed, and only the new one plays', async () => {
    const { cache, vault } = createVaultCache();
    const holds = [cache.hold(WISP), cache.hold(WISP)];
    const before = await holds[0]!.texture;
    await holds[1]!.texture;
    await change(vault, WISP);

    const shown: Texture[] = [];
    expect(await cache.reload(WISP, (texture) => shown.push(texture))).toBe(true);

    expect(made).toHaveLength(2);
    expect(shown).toEqual([await cache.hold(WISP).texture]);
    expect(shown[0]).not.toBe(before);
    expect(before.destroyed).toBe(true);
    expect(made.map((video) => video.released)).toEqual([1, 0]);
    expect([playing(0), playing(1)]).toEqual([false, true]);
  });

  it('keeps each token\'s hold and whether it is seen on the new video of a changed file', async () => {
    const { cache, vault } = createVaultCache();
    const hold = cache.hold(WISP);
    await hold.texture;
    hold.setSeen(false);
    await change(vault, WISP);
    await cache.reload(WISP, () => undefined);
    expect(playing(1)).toBe(false);

    hold.setSeen(true);
    expect(playing(1)).toBe(true);
    hold.release();
    expect(playing(1)).toBe(false);
    cache.evictUnused([]);
    expect(made[1]!.released).toBe(1);
  });

  it('takes no second place to play for the new video of a changed file', async () => {
    const { cache, vault } = createVaultCache();
    await cache.hold(WISP).texture;
    await cache.hold(GHOST).texture;
    await cache.hold(SHADE).texture;
    await change(vault, WISP);
    await cache.reload(WISP, () => undefined);

    // The budget holds two, and the new video queues as a video loaded now does.
    expect(made.map((_video, index) => playing(index))).toEqual([false, true, true, false]);
  });
});

