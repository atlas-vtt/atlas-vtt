// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ImageSource, Ticker, VideoSource, type Application, type Texture } from 'pixi.js';
import { TFile, type App } from 'obsidian';
import { TextureCache } from '../../src/app/pixi/token-renderer/TextureCache';
import { overwriteStoredImage } from '../../src/app/packages/components/asset-manager/token-creator/storedTokenImage';
import type { OpenedVideo } from '../../src/app/pixi/video/videoElement';
import { animatedImageBytes } from '../fixtures/animatedImageFixtures';
import { createInMemoryApp } from '../mocks/inMemoryVault';
import { stubJsdomGraphics } from '../mocks/jsdomGraphics';

/**
 * The view's videos, opened as a browser opens them: a while after the bytes were read, and only
 * where they hold a WebM (its EBML header); anything else fails as Chromium's demuxer does.
 */
const made = vi.hoisted(() => [] as OpenedVideo[]);
vi.mock('../../src/app/pixi/video/videoElement', () => ({
  openVideoElement: async (doc: Document, bytes: BlobPart): Promise<OpenedVideo> => {
    const head = new Uint8Array(await new Blob([bytes]).slice(0, 4).arrayBuffer());
    await new Promise((resolve) => setTimeout(resolve, 5));
    if (head[0] !== 0x1a || head[1] !== 0x45 || head[2] !== 0xdf || head[3] !== 0xa3) throw new Error('DEMUXER_ERROR_COULD_NOT_OPEN');
    const element = doc.createElement('video');
    Object.defineProperty(element, 'videoWidth', { value: 64 });
    Object.defineProperty(element, 'videoHeight', { value: 64 });
    const video = { element, release: (): void => undefined };
    made.push(video);
    return video;
  },
}));

const STILL = 'atlas-vtt/collections/Heroes/tokens/qa4.webp';
const MOVING = 'atlas-vtt/collections/Heroes/tokens/qa4.webm';
const WEBM = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01]).buffer;

function view(): Application {
  const gl = { MAX_TEXTURE_SIZE: 0x0d33, isContextLost: (): boolean => false, getParameter: (): number => 4096 };
  return { canvas: document.createElement('canvas'), renderer: { name: 'webgl', gl }, ticker: new Ticker() } as unknown as Application;
}

/** A vault whose renames and writes reach its listeners as Obsidian sends them: each event once its change is made. */
function vaultWithEvents(): App {
  const { app, emit } = createInMemoryApp();
  const renameSpy = vi.spyOn(app.fileManager, 'renameFile');
  const rename = renameSpy.getMockImplementation()!;
  renameSpy.mockImplementation(async (file, path) => {
    const oldPath = file.path;
    await rename(file, path);
    emit('rename', app.vault.getAbstractFileByPath(path), oldPath);
  });
  const modifySpy = vi.spyOn(app.vault, 'modifyBinary');
  const modify = modifySpy.getMockImplementation()!;
  modifySpy.mockImplementation(async (file, data) => {
    await modify(file, data);
    emit('modify', app.vault.getAbstractFileByPath(file.path));
  });
  return app;
}

/**
 * A token placed on `path`, wired to the vault as the token renderer is: a rename moves it onto
 * the new path (`handleFileRenamed`, then a hold of the new art), a modify reloads its art
 * (`TokenCollectionSync`). Reads the texture it shows.
 */
function placeToken(app: App, cache: TextureCache, path: string): { shown: () => Texture | null } {
  let artPath = path;
  let hold = cache.hold(path);
  let shown: Texture | null = null;
  void hold.texture.then((texture) => { shown = texture; });
  app.vault.on('rename', (file, oldPath) => {
    if (oldPath !== artPath) return;
    artPath = file.path;
    const next = cache.hold(artPath);
    void next.texture.then((texture) => {
      shown = texture;
      hold.release();
      hold = next;
    });
  });
  app.vault.on('modify', (file) => {
    if (file instanceof TFile) void cache.reload(file.path, (texture) => { if (file.path === artPath) shown = texture; });
  });
  return { shown: () => shown };
}

describe('a token whose still art is replaced by a video through Edit token', () => {
  let restoreGraphics: () => void;
  beforeEach(() => {
    restoreGraphics = stubJsdomGraphics();
    made.length = 0;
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
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => {
    restoreGraphics();
    vi.restoreAllMocks();
  });

  it('plays the video at once, on the placed token and on one placed after', async () => {
    const app = vaultWithEvents();
    await app.vault.createBinary(STILL, animatedImageBytes('stillWebp'));
    const cache = new TextureCache(app, { idleArtOnGpu: true, videos: { tokenVideoBytes: 1 << 20, tokenVideosPlaying: 4 } });
    cache.setPixiApp(view());
    cache.setMode('play');
    const token = placeToken(app, cache, STILL);
    await vi.waitFor(() => expect(token.shown()).not.toBeNull());

    expect(await overwriteStoredImage(app, STILL, WEBM)).toBe(MOVING);

    await vi.waitFor(() => expect(token.shown()?.source).toBeInstanceOf(VideoSource));
    expect(made.at(-1)?.element.paused).toBe(false);
    expect((await cache.hold(MOVING).texture).source).toBeInstanceOf(VideoSource);
  });

  it('keeps the still, on the token and in the file, when the file cannot take the video\'s name', async () => {
    const app = vaultWithEvents();
    const still = animatedImageBytes('stillWebp');
    await app.vault.createBinary(STILL, still);
    const cache = new TextureCache(app, { idleArtOnGpu: true, videos: { tokenVideoBytes: 1 << 20, tokenVideosPlaying: 4 } });
    cache.setPixiApp(view());
    cache.setMode('play');
    const token = placeToken(app, cache, STILL);
    await vi.waitFor(() => expect(token.shown()).not.toBeNull());
    vi.mocked(app.fileManager.renameFile).mockRejectedValueOnce(new Error('EBUSY: resource busy or locked, rename'));

    await expect(overwriteStoredImage(app, STILL, WEBM)).rejects.toThrow('EBUSY');

    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(token.shown()?.source).toBeInstanceOf(ImageSource);
    expect(token.shown()?.source.destroyed).toBe(false);
    expect(new Uint8Array(await app.vault.readBinary(app.vault.getAbstractFileByPath(STILL) as TFile))).toEqual(new Uint8Array(still));
    // What a view opened after the failure shows of the token.
    const fresh = new TextureCache(app, { idleArtOnGpu: true, videos: { tokenVideoBytes: 1 << 20, tokenVideosPlaying: 4 } });
    fresh.setPixiApp(view());
    expect((await fresh.hold(STILL).texture).source).toBeInstanceOf(ImageSource);
  });
});
