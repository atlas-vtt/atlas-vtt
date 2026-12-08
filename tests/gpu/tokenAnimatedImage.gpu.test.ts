import { Application, Rectangle, Sprite } from 'pixi.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TextureCache } from '../../src/app/pixi/token-renderer/TextureCache';
import { RenderScheduler } from '../../src/app/pixi/RenderScheduler';
import { createInMemoryApp } from '../mocks/inMemoryVault';
import { animatedImageBytes, type AnimatedImageFixture } from '../fixtures/animatedImageFixtures';
import { frameTime } from '../../src/app/pixi/utils/animationFrames';
import { flickeringLight } from './flickeringLight';

const SIZE = 32;
const FILES: Array<[AnimatedImageFixture, string]> = [['gif', 'tokens/wisp.gif'], ['webp', 'tokens/wisp.webp'], ['apng', 'tokens/wisp.png']];
/** The files of ten frames a second; the WebP holds two frames of half a second. */
const TEN_A_SECOND = FILES.filter(([name]) => name !== 'webp');

async function until(ready: () => boolean, ms = 4000): Promise<boolean> {
  const end = performance.now() + ms;
  while (!ready() && performance.now() < end) await new Promise((resolve) => setTimeout(resolve, 20));
  return ready();
}

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

describe('a token whose art is an animated image', () => {
  let app: Application;
  let cache: TextureCache;
  let renders: number;
  /** The display frame of each render (`frameTime`). */
  let renderedAt: number[];

  beforeEach(async () => {
    app = new Application();
    await app.init({ width: SIZE, height: SIZE, backgroundAlpha: 0, antialias: false, resolution: 1, preference: 'webgl' });
    new RenderScheduler(app);
    renders = 0;
    renderedAt = [];
    const render = app.renderer.render.bind(app.renderer);
    vi.spyOn(app.renderer, 'render').mockImplementation((...args: Parameters<typeof render>) => {
      renders++;
      renderedAt.push(frameTime(app.ticker));
      return render(...args);
    });
    const { app: obsidian } = createInMemoryApp();
    for (const [name, path] of FILES) await obsidian.vault.createBinary(path, animatedImageBytes(name));
    cache = new TextureCache(obsidian);
    cache.setPixiApp(app);
    cache.setMode('play');
  });

  afterEach(() => {
    cache.destroyAll();
    app.destroy(true, { children: true });
    vi.restoreAllMocks();
  });

  /** Whether the middle of the stage is red or blue. */
  function colour(): 'red' | 'blue' | 'other' {
    const { pixels } = app.renderer.extract.pixels({ target: app.stage, frame: new Rectangle(0, 0, SIZE, SIZE) });
    const i = ((SIZE / 2) * SIZE + SIZE / 2) * 4;
    const [r, g, b] = [pixels[i]!, pixels[i + 1]!, pixels[i + 2]!];
    if (r > 180 && g < 70 && b < 70) return 'red';
    if (r < 70 && g < 70 && b > 180) return 'blue';
    return 'other';
  }

  it.each(FILES)('plays a %s frame after frame, one texture for every token of the file', async (_name, path) => {
    const holds = Array.from({ length: 20 }, () => cache.hold(path));
    const textures = await Promise.all(holds.map((hold) => hold.texture));
    expect(new Set(textures.map((texture) => texture.source)).size).toBe(1);
    app.stage.addChild(new Sprite({ texture: textures[0]!, width: SIZE, height: SIZE }));

    expect(colour()).toBe('red');
    expect(await until(() => colour() === 'blue')).toBe(true);
    expect(await until(() => colour() === 'red')).toBe(true);
    for (const hold of holds) hold.release();
  });

  it.each(TEN_A_SECOND)('shows a %s on the map\'s animation clock: beside a flickering light it costs no render the light does not cause', async (_name, path) => {
    const light = flickeringLight(app);
    const hold = cache.hold(path);
    const texture = await hold.texture;
    app.stage.addChild(new Sprite({ texture, width: SIZE, height: SIZE }));
    await wait(300);

    let shown = 0;
    texture.source.on('update', () => shown++);
    renderedAt = [];
    await wait(1500);

    // It still plays at its ten frames a second, each on a frame the light renders anyway.
    expect(shown).toBeGreaterThanOrEqual(8);
    expect(light.askedAt.size).toBeGreaterThan(20);
    expect(renderedAt.filter((at) => !light.askedAt.has(at))).toEqual([]);
    light.stop();
    hold.release();
  });

  it('renders nothing while the view is paused or no token that shows it is seen', async () => {
    const hold = cache.hold('tokens/wisp.gif');
    app.stage.addChild(new Sprite({ texture: await hold.texture, width: SIZE, height: SIZE }));
    cache.setMode('pause');
    await wait(200);
    renders = 0;
    await wait(1200);
    expect(renders).toBe(0);

    cache.setMode('play');
    hold.setSeen(false);
    await wait(200);
    renders = 0;
    await wait(1200);
    expect(renders).toBe(0);

    hold.setSeen(true);
    renders = 0;
    await wait(1200);
    // The GIF holds ten frames a second: a render a frame, never one a display frame.
    expect(renders).toBeGreaterThanOrEqual(6);
    expect(renders).toBeLessThanOrEqual(15);
    hold.release();
  });
});
