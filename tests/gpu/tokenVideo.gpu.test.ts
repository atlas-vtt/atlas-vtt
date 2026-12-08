import { Application, Rectangle, Sprite } from 'pixi.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TextureCache } from '../../src/app/pixi/token-renderer/TextureCache';
import { RenderScheduler } from '../../src/app/pixi/RenderScheduler';
import { SpriteFactory } from '../../src/app/pixi/token-renderer/SpriteFactory';
import type { GridSystem } from '../../src/app/grid/GridSystem';
import type { TokenEntity } from '../../src/app/types';
import { createInMemoryApp } from '../mocks/inMemoryVault';
import { TOKEN_VIDEO_SIZE, tokenVideoWebm } from '../fixtures/tokenVideoFixture';
import { frameTime } from '../../src/app/pixi/utils/animationFrames';
import { flickeringLight } from './flickeringLight';

const WISP = 'tokens/wisp.webm';
const SIZE = TOKEN_VIDEO_SIZE;
type Colour = 'red' | 'blue' | 'clear' | 'other';

/** Names a pixel by its channels; video decoding moves them a little. */
function nameOf(r: number, g: number, b: number, a: number): Colour {
  if (a < 10) return 'clear';
  if (r > 180 && g < 70 && b < 70) return 'red';
  if (r < 70 && g < 70 && b > 180) return 'blue';
  return 'other';
}

async function until(ready: () => boolean, ms = 5000): Promise<boolean> {
  const end = performance.now() + ms;
  while (!ready() && performance.now() < end) await new Promise((resolve) => setTimeout(resolve, 20));
  return ready();
}

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

describe('a token whose art is a video', () => {
  let app: Application;
  let cache: TextureCache;
  let renders: number;
  /** The display frame of each render (`frameTime`). */
  let renderedAt: number[];
  let videosMade: number;

  beforeEach(async () => {
    app = new Application();
    await app.init({ width: SIZE, height: SIZE, backgroundAlpha: 0, antialias: false, resolution: 1, preferWebGLVersion: 2, preference: 'webgl' });
    new RenderScheduler(app);
    renders = 0;
    renderedAt = [];
    const render = app.renderer.render.bind(app.renderer);
    vi.spyOn(app.renderer, 'render').mockImplementation((...args: Parameters<typeof render>) => {
      renders++;
      renderedAt.push(frameTime(app.ticker));
      return render(...args);
    });
    videosMade = 0;
    const createElement = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tag: string, options?: ElementCreationOptions) => {
      if (tag === 'video') videosMade++;
      return createElement(tag, options);
    });
    const { app: obsidian } = createInMemoryApp();
    await obsidian.vault.createBinary(WISP, tokenVideoWebm());
    cache = new TextureCache(obsidian);
    cache.setPixiApp(app);
    cache.setMode('play');
  });

  afterEach(() => {
    cache.destroyAll();
    app.destroy(true, { children: true });
    vi.restoreAllMocks();
  });

  /** The colour of the stage at `x`, `y`, read from a picture of it. */
  function colourAt(x: number, y: number): Colour {
    const { pixels } = app.renderer.extract.pixels({ target: app.stage, frame: new Rectangle(0, 0, SIZE, SIZE) });
    const i = (y * SIZE + x) * 4;
    return nameOf(pixels[i]!, pixels[i + 1]!, pixels[i + 2]!, pixels[i + 3]!);
  }

  it('plays frame after frame, transparent around the disc the video draws', async () => {
    const hold = cache.hold(WISP);
    app.stage.addChild(new Sprite({ texture: await hold.texture, width: SIZE, height: SIZE }));

    expect(colourAt(SIZE / 2, SIZE / 2)).toBe('red');
    expect(colourAt(1, 1)).toBe('clear');
    // Only the video's second second is blue.
    expect(await until(() => colourAt(SIZE / 2, SIZE / 2) === 'blue')).toBe(true);
    expect(colourAt(1, 1)).toBe('clear');
    expect(colourAt(SIZE - 2, SIZE - 2)).toBe('clear');
    hold.release();
  });

  it('plays on a framed token\'s disc, turned with the token', async () => {
    const hold = cache.hold(WISP);
    const factory = new SpriteFactory({ getOptions: () => ({ size: SIZE }) } as unknown as GridSystem);
    const token = { id: 'wisp', x: SIZE / 2, y: SIZE / 2, size: 1, imagePath: WISP, rotation: 90 } as TokenEntity;
    const group = await factory.createTokenSprite(token, await hold.texture, hold);
    factory.updateTokenRotation(group, 90);
    app.stage.addChild(group);

    expect(colourAt(SIZE / 2, SIZE / 2)).toBe('red');
    expect(await until(() => colourAt(SIZE / 2, SIZE / 2) === 'blue')).toBe(true);
    factory.destroyTokenSprite(group);
    hold.release();
  });

  it('makes one video and one texture source for 150 tokens of one file', async () => {
    const holds = Array.from({ length: 150 }, () => cache.hold(WISP));
    const textures = await Promise.all(holds.map((hold) => hold.texture));
    for (const texture of textures) app.stage.addChild(new Sprite({ texture, width: SIZE, height: SIZE }));
    await wait(300);

    expect(videosMade).toBe(1);
    expect(new Set(textures.map((texture) => texture.source)).size).toBe(1);
    // As many renders as with one token: one a decoded frame, at 10 a second.
    renders = 0;
    await wait(1000);
    expect(renders).toBeGreaterThanOrEqual(5);
    expect(renders).toBeLessThanOrEqual(14);
    for (const hold of holds) hold.release();
  });

  it('renders once a decoded frame while it plays, and not at all while no token that shows it is seen', async () => {
    const hold = cache.hold(WISP);
    app.stage.addChild(new Sprite({ texture: await hold.texture, width: SIZE, height: SIZE }));
    hold.setSeen(false);
    await wait(200);

    renders = 0;
    await wait(1000);
    expect(renders).toBe(0);

    hold.setSeen(true);
    renders = 0;
    await wait(1000);
    // 10 frames a second; the display renders 60 times a second where every tick rendered.
    expect(renders).toBeGreaterThanOrEqual(5);
    expect(renders).toBeLessThanOrEqual(14);
    hold.release();
  });

  it('shows its frames on the map\'s animation clock: beside a flickering light it costs no render the light does not cause', async () => {
    const light = flickeringLight(app);
    const hold = cache.hold(WISP);
    const texture = await hold.texture;
    app.stage.addChild(new Sprite({ texture, width: SIZE, height: SIZE }));
    await wait(300);

    let shown = 0;
    texture.source.on('update', () => shown++);
    renderedAt = [];
    await wait(1500);

    // The video still plays at its 10 frames a second, each on a frame the light renders anyway.
    expect(shown).toBeGreaterThanOrEqual(8);
    expect(light.askedAt.size).toBeGreaterThan(20);
    expect(renderedAt.filter((at) => !light.askedAt.has(at))).toEqual([]);
    light.stop();
    hold.release();
  });

  it('renders nothing while the view is paused or has animation off', async () => {
    const hold = cache.hold(WISP);
    app.stage.addChild(new Sprite({ texture: await hold.texture, width: SIZE, height: SIZE }));
    for (const mode of ['pause', 'poster'] as const) {
      cache.setMode(mode);
      await wait(200);
      const shown = colourAt(SIZE / 2, SIZE / 2);
      renders = 0;
      await wait(1000);
      expect(renders).toBe(0);
      expect(colourAt(SIZE / 2, SIZE / 2)).toBe(shown);
    }
    hold.release();
  });
});
