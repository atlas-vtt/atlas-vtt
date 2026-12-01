// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CanvasSource, ImageSource, Ticker, VideoSource, type Application, type Texture } from 'pixi.js';
import type { App, TFile } from 'obsidian';
import { TextureCache } from '../../src/app/pixi/token-renderer/TextureCache';
import type { OpenedVideo } from '../../src/app/pixi/video/videoElement';
import { animatedImageBytes } from '../fixtures/animatedImageFixtures';
import { createInMemoryApp } from '../mocks/inMemoryVault';
import { stubJsdomGraphics } from '../mocks/jsdomGraphics';

/** Whether `bytes` start with `head`. */
async function startsWith(bytes: BlobPart, head: readonly number[]): Promise<boolean> {
  const start = new Uint8Array(await new Blob([bytes]).slice(0, head.length).arrayBuffer());
  return head.every((byte, index) => start[index] === byte);
}

const later = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 5));
const EBML = [0x1a, 0x45, 0xdf, 0xa3];
const BROKEN = [...'broken'].map((c) => c.charCodeAt(0));

// A browser's video opens a while after the bytes were read, and only for a WebM.
vi.mock('../../src/app/pixi/video/videoElement', () => ({
  openVideoElement: async (doc: Document, bytes: BlobPart): Promise<OpenedVideo> => {
    const webm = await startsWith(bytes, EBML);
    await later();
    if (!webm) throw new Error('DEMUXER_ERROR_COULD_NOT_OPEN');
    const element = doc.createElement('video');
    Object.defineProperty(element, 'videoWidth', { value: 32 });
    Object.defineProperty(element, 'videoHeight', { value: 32 });
    return { element, release: (): void => undefined };
  },
}));

// jsdom decodes every image; bytes that are no image fail as a browser's decoder does, a while after.
vi.mock('../../src/app/pixi/decodedImage', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/app/pixi/decodedImage')>();
  return {
    ...actual,
    decodeImage: async (...args: Parameters<typeof actual.decodeImage>): ReturnType<typeof actual.decodeImage> => {
      const broken = await startsWith(args[0], BROKEN);
      await later();
      if (broken) throw new Error('The source image cannot be decoded.');
      return actual.decodeImage(...args);
    },
  };
});

/** WebCodecs' decoder, which reads an animation only of the type it is told: a GIF named so, never a WebP. */
class FakeImageDecoder {
  readonly tracks: { ready: Promise<void>; selectedTrack: { animated: boolean; frameCount: number } };
  constructor({ data, type }: { data: ArrayBuffer; type: string }) {
    const gif = new TextDecoder().decode(data.slice(0, 3)) === 'GIF';
    this.tracks = {
      ready: later().then(() => { if (!gif || type !== 'image/gif') throw new Error('EncodingError'); }),
      selectedTrack: { animated: true, frameCount: 2 },
    };
  }
  decode(): Promise<{ image: { displayWidth: number; displayHeight: number; duration: number; close(): void } }> {
    return Promise.resolve({ image: { displayWidth: 32, displayHeight: 32, duration: 100_000, close: () => undefined } });
  }
  close(): void {}
}

const WEBM = new Uint8Array([...EBML, 0x9f, 0x42, 0x86, 0x81, 0x01]).buffer;

/** Per kind of art: a file, bytes that cannot be opened as it, bytes that can, and whether a texture is that art. */
const KINDS = [
  { kind: 'a still', path: 'tokens/knight.png', bad: new Uint8Array(BROKEN).buffer, good: animatedImageBytes('stillPng'), is: (texture: Texture) => texture.source instanceof ImageSource },
  { kind: 'an animated image', path: 'tokens/wisp.gif', bad: animatedImageBytes('webp'), good: animatedImageBytes('gif'), is: (texture: Texture) => texture.source instanceof CanvasSource && texture.label === 'tokens/wisp.gif' },
  { kind: 'a video', path: 'tokens/ghost.webm', bad: animatedImageBytes('stillWebp'), good: WEBM, is: (texture: Texture) => texture.source instanceof VideoSource },
] as const;

function view(): Application {
  const gl = { MAX_TEXTURE_SIZE: 0x0d33, isContextLost: (): boolean => false, getParameter: (): number => 4096 };
  return { canvas: document.createElement('canvas'), renderer: { name: 'webgl', gl }, ticker: new Ticker() } as unknown as Application;
}

async function cacheOf(path: string, bytes: ArrayBuffer): Promise<{ cache: TextureCache; vault: App['vault'] }> {
  const { app } = createInMemoryApp();
  await app.vault.createBinary(path, bytes);
  const cache = new TextureCache(app, { idleArtOnGpu: true, videos: { tokenVideoBytes: 1 << 20, tokenVideosPlaying: 4 } });
  cache.setPixiApp(view());
  cache.setMode('play');
  return { cache, vault: app.vault };
}

async function write(vault: App['vault'], path: string, bytes: ArrayBuffer): Promise<void> {
  await vault.modifyBinary(vault.getAbstractFileByPath(path) as TFile, bytes);
}

describe('token art that could not be opened, when its file changes', () => {
  let restoreGraphics: () => void;
  beforeEach(() => {
    restoreGraphics = stubJsdomGraphics();
    vi.stubGlobal('ImageDecoder', FakeImageDecoder);
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve());
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
    Object.assign(HTMLVideoElement.prototype, { requestVideoFrameCallback: () => 1, cancelVideoFrameCallback: () => undefined });
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => {
    restoreGraphics();
    vi.restoreAllMocks();
  });

  it.each(KINDS)('is opened again for the tokens showing it: $kind', async ({ path, bad, good, is }) => {
    const { cache, vault } = await cacheOf(path, bad);
    const hold = cache.hold(path);
    expect(is(await hold.texture)).toBe(false);

    await write(vault, path, good);
    const shown: Texture[] = [];
    expect(await cache.reload(path, (texture) => shown.push(texture))).toBe(true);

    expect(shown.map(is)).toEqual([true]);
    expect(await cache.hold(path).texture).toBe(shown[0]);
  });

  it.each(KINDS)('shows the changed file when it changes while opening: $kind', async ({ path, bad, good, is }) => {
    const { cache, vault } = await cacheOf(path, bad);
    const hold = cache.hold(path);

    await write(vault, path, good);
    expect(await cache.reload(path, () => undefined)).toBe(false);

    const texture = await hold.texture;
    expect(is(texture)).toBe(true);
    expect(await cache.hold(path).texture).toBe(texture);
  });

  it('keeps nothing of a changed file that is no art of the view: every note and autosave of the vault passes here', async () => {
    const { cache, vault } = await cacheOf('tokens/ghost.webp', animatedImageBytes('stillWebp'));
    const read = vi.mocked(vault.readBinary).mock.calls.length;

    for (let note = 0; note < 50; note++) expect(await cache.reload(`Notes/session-${note}.md`, () => undefined)).toBe(false);
    expect(await cache.reload('tokens/ghost.webp', () => undefined)).toBe(false);

    expect(vi.mocked(vault.readBinary).mock.calls.length).toBe(read);
    expect((Reflect.get(cache, 'versions') as Map<string, number>).size).toBe(0);
  });
});
