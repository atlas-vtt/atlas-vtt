// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ImageSource, CanvasSource } from 'pixi.js';
import { mayBeAnimated } from '../../src/app/pixi/token-renderer/art/animatedImage';
import { TextureCache } from '../../src/app/pixi/token-renderer/TextureCache';
import { animatedImageBytes } from '../fixtures/animatedImageFixtures';
import { createInMemoryApp } from '../mocks/inMemoryVault';
import { stubJsdomGraphics } from '../mocks/jsdomGraphics';

/** The first bytes of a WebP without the extended header: a still. */
function stillWebp(): ArrayBuffer {
  return new Uint8Array([...'RIFF'].map((c) => c.charCodeAt(0)).concat([0, 0, 0, 0], [...'WEBPVP8 '].map((c) => c.charCodeAt(0)), new Array(16).fill(0))).buffer;
}

describe('which images may move', () => {
  it('reads an animated GIF, WebP and PNG from their headers, and a still PNG and WebP as stills', () => {
    expect(mayBeAnimated(animatedImageBytes('gif'))).toBe(true);
    expect(mayBeAnimated(animatedImageBytes('webp'))).toBe(true);
    expect(mayBeAnimated(animatedImageBytes('apng'))).toBe(true);
    expect(mayBeAnimated(animatedImageBytes('stillPng'))).toBe(false);
    expect(mayBeAnimated(stillWebp())).toBe(false);
    expect(mayBeAnimated(new ArrayBuffer(0))).toBe(false);
  });
});

describe('an animated image where the browser cannot decode it frame by frame', () => {
  let restoreGraphics: () => void;
  beforeEach(() => {
    restoreGraphics = stubJsdomGraphics();
  });
  afterEach(() => restoreGraphics());

  it('shows as a still, as before', async () => {
    expect(typeof globalThis.ImageDecoder).toBe('undefined');
    const { app } = createInMemoryApp();
    await app.vault.createBinary('tokens/wisp.gif', animatedImageBytes('gif'));
    const cache = new TextureCache(app);
    cache.setPixiApp({ renderer: {}, ticker: {} } as never);

    const texture = await cache.hold('tokens/wisp.gif').texture;

    expect(texture.source instanceof ImageSource || texture.source instanceof CanvasSource).toBe(true);
    expect(texture.label).toBe('tokens/wisp.gif');
  });
});
