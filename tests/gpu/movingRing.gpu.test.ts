import { Application, Rectangle, Texture } from 'pixi.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GridSystem } from '../../src/app/grid/GridSystem';
import { RenderScheduler, requestRender } from '../../src/app/pixi/RenderScheduler';
import { dyedPictureCount } from '../../src/app/pixi/token-renderer/look/dyedFrames';
import { heldPictureCount } from '../../src/app/pixi/token-renderer/look/lookPictures';
import { SpriteFactory } from '../../src/app/pixi/token-renderer/SpriteFactory';
import { TextureCache } from '../../src/app/pixi/token-renderer/TextureCache';
import { setTokenLookSeen } from '../../src/app/pixi/token-renderer/tokenArtwork';
import type { TokenGroupContainer } from '../../src/app/pixi/token-renderer/types';
import type { ShownLook } from '../../src/app/tokenLooks/shownLook';
import type { TokenEntity } from '../../src/app/types';
import { animatedImageBytes, type AnimatedImageFixture } from '../fixtures/animatedImageFixtures';
import { tokenVideoWebm } from '../fixtures/tokenVideoFixture';
import { installTestLooks, ownRing, PLAIN_LOOK, solidPicture, type TestLooks } from '../helpers/lookFixtures';
import { createInMemoryApp } from '../mocks/inMemoryVault';

/**
 * Rings and effects that move, drawn as the map draws them: a file of a red and a blue frame lies over the whole token
 * (its still is yellow), so the token's middle tells which frame shows.
 */

const CELL = 64;
const FILES: Array<[AnimatedImageFixture, string]> = [['gif', 'rings/flame.gif'], ['webp', 'rings/flame.webp'], ['apng', 'rings/flame.png']];
const GIF = 'rings/flame.gif';
const WEBM = 'rings/flame.webm';
const YELLOW_STILL = 'rings/still.png';
const factoryGrid = { getOptions: () => ({ size: CELL, type: 'square' }) } as unknown as GridSystem;

const movingRing = (path: string, changes: Parameters<typeof ownRing>[1] = {}): ShownLook =>
  ({ ...PLAIN_LOOK, ring: ownRing(YELLOW_STILL, { animation: { kind: 'vault', path }, opening: { x: 0, y: 0, radius: 0.5 }, ...changes }) });

async function until(ready: () => boolean, ms = 4000): Promise<boolean> {
  const end = performance.now() + ms;
  while (!ready() && performance.now() < end) await new Promise((resolve) => setTimeout(resolve, 20));
  return ready();
}
const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

describe('a ring that moves', () => {
  let app: Application;
  let cache: TextureCache;
  let factory: SpriteFactory;
  let looks: TestLooks;
  let groups: TokenGroupContainer[];
  let renders: number;
  let picturesBefore: number;

  beforeEach(async () => {
    app = new Application();
    await app.init({ width: CELL, height: CELL, backgroundAlpha: 0, antialias: false, resolution: 1, preference: 'webgl' });
    new RenderScheduler(app);
    renders = 0;
    const render = app.renderer.render.bind(app.renderer);
    vi.spyOn(app.renderer, 'render').mockImplementation((...args: Parameters<typeof render>) => {
      renders++;
      return render(...args);
    });
    const { app: obsidian } = createInMemoryApp();
    looks = installTestLooks();
    looks.files.set(YELLOW_STILL, solidPicture('#ffff00'));
    for (const [name, path] of FILES) {
      await obsidian.vault.createBinary(path, animatedImageBytes(name));
      looks.files.set(path, 'there');
    }
    await obsidian.vault.createBinary(WEBM, tokenVideoWebm());
    looks.files.set(WEBM, 'there');
    await obsidian.vault.createBinary('rings/broken.gif', new Uint8Array([1, 2, 3]).buffer);
    looks.files.set('rings/broken.gif', 'there');
    cache = new TextureCache(obsidian);
    cache.setPixiApp(app);
    cache.setMode('play');
    factory = new SpriteFactory(factoryGrid);
    factory.movingPictures = cache.movingPictures;
    factory.onLookRedrawn = () => requestRender(app);
    groups = [];
    picturesBefore = heldPictureCount();
  });

  afterEach(() => {
    for (const group of groups) if (!group.destroyed) factory.destroyTokenSprite(group);
    looks.restore();
    cache.destroyAll();
    app.destroy(true, { children: true });
    vi.restoreAllMocks();
  });

  async function place(id: string, look: ShownLook): Promise<TokenGroupContainer> {
    looks.set(id, look);
    const token = { id, kind: 'character', x: CELL / 2, y: CELL / 2, size: 1, imagePath: '' } as unknown as TokenEntity;
    const hold = cache.hold('');
    const group = await factory.createTokenSprite(token, Texture.WHITE, hold);
    app.stage.addChild(group);
    groups.push(group);
    return group;
  }

  function middle(): readonly [number, number, number] {
    const { pixels } = app.renderer.extract.pixels({ target: app.stage, frame: new Rectangle(0, 0, CELL, CELL) });
    const i = ((CELL / 2) * CELL + CELL / 2) * 4;
    return [pixels[i]!, pixels[i + 1]!, pixels[i + 2]!];
  }
  const isRed = ([r, g, b]: readonly number[]): boolean => r! > 180 && g! < 70 && b! < 70;
  const isBlue = ([r, g, b]: readonly number[]): boolean => r! < 70 && g! < 70 && b! > 180;
  const isYellow = ([r, g, b]: readonly number[]): boolean => r! > 180 && g! > 180 && b! < 70;

  it.each(FILES)('shows every frame of a %s, its still until the first is there and nothing between', async (_name, path) => {
    await place('a', movingRing(path));
    const seen = new Set<string>();
    const kind = (): string => (isRed(middle()) ? 'red' : isBlue(middle()) ? 'blue' : isYellow(middle()) ? 'still' : `other ${middle().join()}`);
    // The still itself loads first; until then Atlas's stand-in ring shows.
    await until(() => kind() === 'still' || kind() === 'red');
    await until(() => {
      seen.add(kind());
      return seen.has('red') && seen.has('blue');
    });
    expect([...seen].filter((shown) => shown !== 'still').sort()).toEqual(['blue', 'red']);
  });

  it('takes the token\'s colour on every frame, light and dark kept, beside the same ring without a colour', async () => {
    const plain = await place('plain', movingRing(GIF, { recolours: true }));
    await place('green', { ...movingRing(GIF, { recolours: true }), colour: '#00ff00' });
    const greens = new Set<number>();
    // Greys of red and of blue under pure green: 0.3 and 0.11 of it.
    expect(await until(() => {
      const [r, g, b] = middle();
      if (r < 12 && b < 12 && Math.abs(g - 76) < 12) greens.add(76);
      if (r < 12 && b < 12 && Math.abs(g - 28) < 12) greens.add(28);
      return greens.size === 2;
    })).toBe(true);
    app.stage.addChild(plain);
    expect(await until(() => isRed(middle()))).toBe(true);
    expect(await until(() => isBlue(middle()))).toBe(true);
    expect(dyedPictureCount()).toBe(1);
  });

  it('plays a see-through WebM, plain and in the token\'s colour, clear where the video is', async () => {
    await place('a', movingRing(WEBM, { recolours: true }));
    expect(await until(() => isRed(middle()))).toBe(true);
    expect(await until(() => isBlue(middle()))).toBe(true);
    await place('b', { ...movingRing(WEBM, { recolours: true }), colour: '#00ff00' });
    const green = (value: number) => (): boolean => { const [r, g, b] = middle(); return r < 20 && b < 20 && Math.abs(g - value) < 20; };
    expect(await until(green(76))).toBe(true);
    expect(await until(green(28))).toBe(true);
    const { pixels } = app.renderer.extract.pixels({ target: app.stage, frame: new Rectangle(0, 0, CELL, CELL) });
    expect(pixels[3]).toBe(0);
  });

  it.each(['front', 'behind'] as const)('moves an effect %s of the token', async (at) => {
    const effect = { picture: { kind: 'vault', path: YELLOW_STILL }, animation: { kind: 'vault', path: GIF }, span: 1, at, tinted: false } as const;
    const group = await place('a', { ...PLAIN_LOOK, ring: null, effects: [effect] });
    if (at === 'behind') group.getChildByLabel('tokenLookBehind')!.getChildByLabel('tokenArt')!.visible = false;
    const redrawnVisible = (): void => { const art = at === 'behind' && group.getChildByLabel('tokenLookBehind')!.getChildByLabel('tokenArt'); if (art) art.visible = false; };
    expect(await until(() => { redrawnVisible(); return isRed(middle()); })).toBe(true);
    expect(await until(() => { redrawnVisible(); return isBlue(middle()); })).toBe(true);
  });

  it('plays one file once for every token that wears it, and closes it with the last', async () => {
    const opened = vi.spyOn(globalThis, 'ImageDecoder');
    for (let i = 0; i < 40; i++) await place(`t${i}`, { ...movingRing(GIF, { recolours: true }), ...(i % 2 && { colour: '#00ff00' }) });
    await until(() => dyedPictureCount() === 1 && isRed(middle()));
    expect(opened).toHaveBeenCalledTimes(1);
    const { close } = ImageDecoder.prototype;
    const closed = vi.spyOn(ImageDecoder.prototype, 'close').mockImplementation(function (this: ImageDecoder) { close.call(this); });
    for (const group of groups.slice(0, 39)) factory.destroyTokenSprite(group);
    expect(closed).not.toHaveBeenCalled();
    factory.destroyTokenSprite(groups[39]!);
    expect(closed).toHaveBeenCalledTimes(1);
    expect(dyedPictureCount()).toBe(0);
    expect(heldPictureCount()).toBe(picturesBefore);
  });

  it('asks for no frame and causes no render while the token is out of view or the view holds what moves', async () => {
    const group = await place('a', movingRing(GIF));
    expect(await until(() => isBlue(middle()))).toBe(true);
    for (const [stop, go] of [
      [() => setTokenLookSeen(group, false), () => setTokenLookSeen(group, true)],
      [() => cache.setMode('pause'), () => cache.setMode('play')],
    ] as const) {
      stop();
      await wait(100);
      renders = 0;
      await wait(700);
      expect(renders).toBe(0);
      go();
      await wait(700);
      expect(renders).toBeGreaterThan(3);
    }
  });

  it('lets go of the moving ring when the token puts on another, and shows that one', async () => {
    await place('a', movingRing(GIF));
    expect(await until(() => isRed(middle()))).toBe(true);
    const closed = vi.spyOn(ImageDecoder.prototype, 'close');
    looks.files.set('rings/white.png', solidPicture('#ffffff'));
    looks.set('a', { ...PLAIN_LOOK, ring: ownRing('rings/white.png') });
    factory.updateTokenSize('a', groups[0]!, 1);
    expect(await until(() => middle().every((value) => value > 240))).toBe(true);
    await wait(50);
    expect(closed).toHaveBeenCalled();
  });

  it('keeps the still of a ring whose moving file cannot be read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await place('a', movingRing('rings/broken.gif'));
    expect(await until(() => isYellow(middle()))).toBe(true);
    await wait(500);
    expect(isYellow(middle())).toBe(true);
  });

  it('keeps the still of a ring whose video lost its transparency, as Safari plays it', async () => {
    const probe = CanvasRenderingContext2D.prototype.getImageData;
    vi.spyOn(CanvasRenderingContext2D.prototype, 'getImageData').mockImplementation(function (this: CanvasRenderingContext2D, ...args: Parameters<typeof probe>) {
      const read = probe.apply(this, args);
      if (this.canvas.width === 16) for (let i = 3; i < read.data.length; i += 4) read.data[i] = 255;
      return read;
    } as typeof probe);
    await place('a', movingRing(WEBM));
    expect(await until(() => isYellow(middle()))).toBe(true);
    await wait(900);
    expect(isYellow(middle())).toBe(true);
  });

  it('goes on with the new file where the ring\'s is replaced', async () => {
    await place('a', movingRing(GIF));
    expect(await until(() => isRed(middle()))).toBe(true);
    expect(await cache.reload(GIF, () => undefined)).toBe(true);
    expect(await until(() => isBlue(middle()))).toBe(true);
    expect(await until(() => isRed(middle()))).toBe(true);
  });
});
