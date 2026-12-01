// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ImageSource, CanvasSource } from 'pixi.js';
import { TextureCache } from '../../src/app/pixi/token-renderer/TextureCache';
import { animatedImageBytes } from '../fixtures/animatedImageFixtures';
import { createInMemoryApp } from '../mocks/inMemoryVault';
import { stubJsdomGraphics } from '../mocks/jsdomGraphics';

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
