import { Application, Rectangle, Sprite, type Texture } from 'pixi.js';
import type { TFile } from 'obsidian';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TextureCache } from '../../src/app/pixi/token-renderer/TextureCache';
import { RenderScheduler } from '../../src/app/pixi/RenderScheduler';
import { createInMemoryApp } from '../mocks/inMemoryVault';
import { animatedImageBytes } from '../fixtures/animatedImageFixtures';
import { TOKEN_VIDEO_SIZE, tokenVideoWebm } from '../fixtures/tokenVideoFixture';

const SIZE = TOKEN_VIDEO_SIZE;
const STILL = 'tokens/still.png';
const GIF = 'tokens/wisp.gif';
const VIDEO = 'tokens/wisp.webm';

async function until(ready: () => boolean, ms = 4000): Promise<boolean> {
  const end = performance.now() + ms;
  while (!ready() && performance.now() < end) await new Promise((resolve) => setTimeout(resolve, 20));
  return ready();
}

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

describe('token art whose file changed', () => {
  let app: Application;
  let cache: TextureCache;
  let obsidian: ReturnType<typeof createInMemoryApp>['app'];
  let renders: number;
  let videos: HTMLVideoElement[];

  beforeEach(async () => {
    app = new Application();
    await app.init({ width: SIZE, height: SIZE, backgroundAlpha: 0, antialias: false, resolution: 1, preferWebGLVersion: 2, preference: 'webgl' });
    new RenderScheduler(app);
    renders = 0;
    const render = app.renderer.render.bind(app.renderer);
    vi.spyOn(app.renderer, 'render').mockImplementation((...args: Parameters<typeof render>) => {
      renders++;
      return render(...args);
    });
    videos = [];
    const createElement = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tag: string, options?: ElementCreationOptions) => {
      const element = createElement(tag, options);
      if (element instanceof HTMLVideoElement) videos.push(element);
      return element;
    });
    obsidian = createInMemoryApp().app;
    await obsidian.vault.createBinary(STILL, animatedImageBytes('stillPng'));
    await obsidian.vault.createBinary(GIF, animatedImageBytes('gif'));
    await obsidian.vault.createBinary(VIDEO, tokenVideoWebm());
    cache = new TextureCache(obsidian);
    cache.setPixiApp(app);
    cache.setMode('play');
  });

  afterEach(() => {
    cache.destroyAll();
    app.destroy(true, { children: true });
    vi.restoreAllMocks();
  });

  async function change(path: string, bytes: ArrayBuffer): Promise<void> {
    await obsidian.vault.modifyBinary(obsidian.vault.getAbstractFileByPath(path) as TFile, bytes);
  }

  /** Reloads `path` and gives every texture `reload` showed. */
  async function reload(path: string): Promise<{ reloaded: boolean; shown: Texture[] }> {
    const shown: Texture[] = [];
    const reloaded = await cache.reload(path, (texture) => shown.push(texture));
    return { reloaded, shown };
  }

  function colour(): 'red' | 'blue' | 'other' {
    const { pixels } = app.renderer.extract.pixels({ target: app.stage, frame: new Rectangle(0, 0, SIZE, SIZE) });
    const i = ((SIZE / 2) * SIZE + SIZE / 2) * 4;
    const [r, g, b] = [pixels[i]!, pixels[i + 1]!, pixels[i + 2]!];
    if (r > 180 && g < 70 && b < 70) return 'red';
    if (r < 70 && g < 70 && b > 180) return 'blue';
    return 'other';
  }

  /** Renders over a second while `texture` is on the stage. */
  async function rendersOver(texture: Texture): Promise<number> {
    app.stage.removeChildren();
    app.stage.addChild(new Sprite({ texture, width: SIZE, height: SIZE }));
    await wait(200);
    renders = 0;
    await wait(1000);
    return renders;
  }

  it.each([STILL, GIF])('shows the new content of %s on its tokens and frees the old', async (path) => {
    const hold = cache.hold(path);
    const before = await hold.texture;
    await change(path, animatedImageBytes('stillPng'));

    const { reloaded, shown } = await reload(path);

    expect({ reloaded, shownNew: shown.length === 1 && shown[0] !== before, oldFreed: before.destroyed }).toEqual({ reloaded: true, shownNew: true, oldFreed: true });
    hold.release();
  });

  it('plays a still PNG that became an animated one', async () => {
    const hold = cache.hold(STILL);
    await hold.texture;
    await change(STILL, animatedImageBytes('apng'));

    const { reloaded, shown } = await reload(STILL);
    expect(reloaded).toBe(true);
    app.stage.addChild(new Sprite({ texture: shown[0]!, width: SIZE, height: SIZE }));
    expect(await until(() => colour() === 'blue')).toBe(true);
    hold.release();
  });

  it('stops playing an animated image that became a still, and renders nothing after', async () => {
    const hold = cache.hold(GIF);
    const before = await hold.texture;
    await change(GIF, animatedImageBytes('stillPng'));

    const { shown } = await reload(GIF);

    expect(before.destroyed).toBe(true);
    expect(await rendersOver(shown[0]!)).toBe(0);
    hold.release();
  });

  it('keeps an animated image unseen on its new frames while its token is unseen, and plays it once seen', async () => {
    const hold = cache.hold(GIF);
    await hold.texture;
    hold.setSeen(false);
    await change(GIF, animatedImageBytes('gif'));
    const { reloaded, shown } = await reload(GIF);

    expect(reloaded).toBe(true);
    expect(await rendersOver(shown[0]!)).toBe(0);
    hold.setSeen(true);
    // Ten frames a second, played once: the old frames stopped with the old image.
    const playing = await rendersOver(shown[0]!);
    expect(playing).toBeGreaterThanOrEqual(6);
    expect(playing).toBeLessThanOrEqual(15);
    hold.release();
  });

  it('plays the new video of a changed video file on every token, the old one paused and let go of', async () => {
    const holds = [cache.hold(VIDEO), cache.hold(VIDEO)];
    const before = await holds[0]!.texture;
    await holds[1]!.texture;
    await change(VIDEO, tokenVideoWebm());

    const { reloaded, shown } = await reload(VIDEO);

    expect(reloaded).toBe(true);
    expect(shown).toHaveLength(1);
    expect(shown[0]).not.toBe(before);
    expect(before.destroyed).toBe(true);
    expect(shown[0]!.destroyed).toBe(false);
    // One video plays: the new one. Ten frames a second, never twice that.
    expect(await until(() => videos.filter((video) => !video.paused).length === 1)).toBe(true);
    expect(videos.filter((video) => !video.paused)).not.toContain(videos[0]);
    const playing = await rendersOver(shown[0]!);
    expect(playing).toBeGreaterThanOrEqual(5);
    expect(playing).toBeLessThanOrEqual(14);
    for (const hold of holds) hold.release();
  });
});
