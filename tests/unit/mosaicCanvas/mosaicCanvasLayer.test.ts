// @vitest-environment jsdom
import { Sprite, Ticker, type Container } from 'pixi.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MosaicCanvasLayer, viewportCamera, type TesseraSource } from '../../../src/app/pixi/mosaicCanvas/MosaicCanvasLayer';
import { pictureView, visibleTesserae, type TesseraView } from '../../../src/app/pixi/mosaicCanvas/levelOfDetail';
import { parentTessera, pyramidOf, tesseraContentFrame, tesseraKey, tesseraSourceRect, type TesseraRef } from '../../../src/app/pixi/mosaicCanvas/pyramid';
import { TesseraTextureCache } from '../../../src/app/pixi/mosaicCanvas/tesseraTextureCache';
import { UploadPacer } from '../../../src/app/pixi/mosaicCanvas/uploadPacer';
import { MOTION_NORMAL_MS } from '../../../src/app/utils/motion';

class Bitmap {
  readonly close = vi.fn();
  constructor(readonly width: number, readonly height: number) {}
}

interface Pending {
  ref: TesseraRef;
  signal: AbortSignal;
  resolve: (bitmap: ImageBitmap) => void;
}

// 3000 × 2000: level 0 is 6 × 4 tesserae, level 1 (the overview) 3 × 2, level 2 2 × 1, level 3 one tessera.
const pyramid = pyramidOf(3000, 2000);
const OVERVIEW = ['1/0/0', '1/1/0', '1/2/0', '1/0/1', '1/1/1', '1/2/1'];

function harness(options: { camera?: TesseraView | null; drawAtOnce?: boolean; picture?: { width: number; height: number }; finestSide?: number } = {}): {
  layer: MosaicCanvasLayer;
  cache: TesseraTextureCache;
  pending: Pending[];
  requested: () => string[];
  requestRender: ReturnType<typeof vi.fn>;
  frame: () => Promise<void>;
  serve: (until?: (ref: TesseraRef) => boolean) => Promise<void>;
  setCamera: (view: TesseraView | null) => void;
} {
  const ticker = new Ticker();
  let time = 0;
  const requestRender = vi.fn();
  const cache = new TesseraTextureCache({ ticker, renderer: null, requestRender, pacer: new UploadPacer(2, () => 0) });
  const pending: Pending[] = [];
  const all: string[] = [];
  const source: TesseraSource = {
    key: 'hash',
    pyramid,
    ...(options.finestSide === undefined ? {} : { finestSide: options.finestSide }),
    requestTessera: (ref, signal) => new Promise<ImageBitmap>((resolve, reject) => {
      all.push(tesseraKey(ref));
      signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
      pending.push({ ref, signal, resolve });
    }),
  };
  let camera = options.camera ?? null;
  const layer = new MosaicCanvasLayer({
    source, cache, ticker, requestRender, camera: () => camera, drawAtOnce: () => options.drawAtOnce ?? false, picture: options.picture ?? null,
  });
  const frame = async (): Promise<void> => {
    await vi.advanceTimersByTimeAsync(16);
    ticker.update((time += 16));
  };
  const serve = async (accept: (ref: TesseraRef) => boolean = () => true): Promise<void> => {
    for (let round = 0; round < 40; round++) {
      const due = pending.filter(p => !p.signal.aborted && accept(p.ref));
      pending.splice(0, pending.length, ...pending.filter(p => !due.includes(p)));
      for (const { ref, resolve } of due) {
        const rect = tesseraSourceRect(pyramid, ref);
        resolve(new Bitmap(rect.width, rect.height) as unknown as ImageBitmap);
      }
      await frame();
      if (due.length === 0 && pending.every(p => p.signal.aborted || !accept(p.ref))) return;
    }
  };
  return { layer, cache, pending, requested: () => all, requestRender, frame, serve, setCamera: (view) => { camera = view; } };
}

const sprites = (layer: MosaicCanvasLayer): Sprite[] =>
  (layer.container.children as Container[]).flatMap(level => level.children.filter((c): c is Sprite => c instanceof Sprite));
const spriteOf = (layer: MosaicCanvasLayer, key: string): Sprite | undefined => sprites(layer).find(s => s.label === key);
const level0 = (rect: TesseraView['rect']): TesseraView => ({ rect, worldPerScreenPixel: 1 });

describe('MosaicCanvasLayer', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance'] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('is a render group bounded by the world rect, with one container per level scaled to cover the world', () => {
    const { layer } = harness();
    expect(layer.container.isRenderGroup).toBe(true);
    expect(layer.container.boundsArea).toMatchObject({ x: 0, y: 0, width: 3000, height: 2000 });
    const levels = layer.container.children;
    expect(levels).toHaveLength(pyramid.levels.length);
    // Coarsest first, so finer levels lie on top.
    expect(levels.map(level => level.scale.x)).toEqual([...pyramid.levels].reverse().map(level => level.scaleX));
    expect(levels[0]!.scale.y).toBeCloseTo(2000 / 250);
  });

  it('requests the overview first, then the camera\'s tesserae by priority, at most six at once', async () => {
    const { requested, serve, frame } = harness({ camera: level0({ x: 0, y: 0, width: 800, height: 600 }) });
    await frame();
    expect(requested()).toEqual(OVERVIEW);
    await serve();
    // The camera's two by two tesserae and the prefetch ring, nearest first.
    expect(requested().slice(6)).toEqual(['0/0/0', '0/1/0', '0/0/1', '0/1/1', '0/2/0', '0/0/2', '0/2/1', '0/1/2', '0/2/2']);
  });

  it('draws tesserae at integer level-pixel positions with their content frames, untouchable', async () => {
    const { layer, serve, frame } = harness({ camera: level0({ x: 0, y: 0, width: 800, height: 600 }), drawAtOnce: true });
    await frame();
    await serve();
    const tessera = spriteOf(layer, '0/1/1')!;
    expect(tessera).toBeDefined();
    expect([tessera.x, tessera.y]).toEqual([510, 510]);
    expect(tessera.texture.frame).toMatchObject(tesseraContentFrame(pyramid, { level: 0, col: 1, row: 1 }));
    expect(tessera.texture.frame).toMatchObject({ x: 1, y: 1, width: 510, height: 510 });
    expect(tessera.eventMode).toBe('none');
    layer.addDemandRegion(level0({ x: 2600, y: 1600, width: 300, height: 300 }));
    await serve();
    const edge = spriteOf(layer, '0/5/3')!;
    expect([edge.x, edge.y, edge.width, edge.height]).toEqual([2550, 1530, 450, 470]);
    expect(edge.texture.frame).toMatchObject({ x: 1, y: 1, width: 450, height: 470 });
  });

  it('fades tesserae in over an opaque ancestor over the normal motion time, asking for a render at each step, then lets the fallback go', async () => {
    const { layer, cache, serve, frame, requestRender } = harness({ camera: level0({ x: 0, y: 0, width: 1020, height: 1020 }) });
    await frame();
    await serve(ref => ref.level === pyramid.overview);
    // Nothing lies beneath the overview: fading in, it would leave the picture blank.
    const overview = spriteOf(layer, '1/0/0')!;
    expect(overview.alpha).toBe(1);
    await serve();
    const tessera = spriteOf(layer, '0/1/1')!;
    expect(tessera.alpha).toBeLessThan(1);
    requestRender.mockClear();
    await vi.advanceTimersByTimeAsync(MOTION_NORMAL_MS / 2);
    expect(tessera.alpha).toBeGreaterThan(0);
    expect(tessera.alpha).toBeLessThan(1);
    expect(requestRender).toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(MOTION_NORMAL_MS * 2);
    await frame();
    // Its four children are opaque now: the overview tessera is no longer drawn, its texture stays resident.
    expect(tessera.alpha).toBe(1);
    expect(spriteOf(layer, '1/0/0')).toBeUndefined();
    expect(overview.destroyed).toBe(true);
    expect(cache.isReady('hash/1/0/0')).toBe(true);
  });

  it('shows a tessera with no opaque ancestor beneath it at once, where a fade would leave the picture blank', async () => {
    const { layer, serve, frame, setCamera } = harness({ camera: level0({ x: 0, y: 0, width: 800, height: 600 }) });
    await frame();
    await serve();
    await vi.advanceTimersByTimeAsync(MOTION_NORMAL_MS * 2);
    await frame();
    expect(spriteOf(layer, '0/0/0')?.alpha).toBe(1);
    expect(spriteOf(layer, '1/2/1')).toBeUndefined();
    // A jump far away: the overview is the fallback there, and it was never drawn.
    setCamera(level0({ x: 2000, y: 1400, width: 800, height: 600 }));
    await frame();
    expect(spriteOf(layer, '1/2/1')?.alpha).toBe(1);
  });

  it('drops the finer tesserae once the coarser ones are opaque when the camera zooms out', async () => {
    const { layer, serve, frame, setCamera } = harness({ camera: level0({ x: 0, y: 0, width: 800, height: 600 }), drawAtOnce: true });
    await frame();
    await serve();
    expect(spriteOf(layer, '0/0/0')?.visible).toBe(true);
    // The whole map at 1/6: level 2, whose texels cover two thirds of a screen pixel.
    setCamera({ rect: { x: 0, y: 0, width: 3000, height: 2000 }, worldPerScreenPixel: 6 });
    await frame();
    await serve();
    await frame();
    const shown = sprites(layer).filter(sprite => sprite.visible).map(sprite => sprite.label);
    expect(shown.sort()).toEqual(['2/0/0', '2/1/0']);
    expect(sprites(layer).filter(sprite => sprite.label.startsWith('0/'))).toEqual([]);
  });

  it('draws only the camera\'s tesserae that meet its rect: the prefetch ring has its sprites, faded in, but is not drawn', async () => {
    const { layer, serve, frame } = harness({ camera: level0({ x: 0, y: 0, width: 800, height: 600 }), drawAtOnce: true });
    await frame();
    await serve();
    await frame();
    const level0Sprites = sprites(layer).filter(sprite => sprite.label.startsWith('0/'));
    expect(level0Sprites.filter(sprite => sprite.visible).map(sprite => sprite.label).sort()).toEqual(['0/0/0', '0/0/1', '0/1/0', '0/1/1']);
    expect(level0Sprites.filter(sprite => !sprite.visible).map(sprite => sprite.label).sort()).toEqual(['0/0/2', '0/1/2', '0/2/0', '0/2/1', '0/2/2']);
    expect(level0Sprites.every(sprite => sprite.alpha === 1)).toBe(true);
  });

  it('keeps the camera on its level while its zoom hovers about the level\'s edge', async () => {
    const { layer, serve, frame, setCamera } = harness({ camera: level0({ x: 0, y: 0, width: 800, height: 600 }), drawAtOnce: true });
    const shownLevels = (): number[] => [...new Set(sprites(layer).filter(sprite => sprite.visible).map(sprite => Number(sprite.label.split('/')[0])))];
    const at = async (zoom: number): Promise<number[]> => {
      setCamera({ rect: { x: 0, y: 0, width: 800 / zoom, height: 600 / zoom }, worldPerScreenPixel: 1 / zoom });
      await frame();
      await serve();
      await frame();
      return shownLevels();
    };
    expect(await at(1)).toEqual([0]);
    expect(await at(0.45)).toEqual([0]);
    expect(await at(0.42)).toEqual([1]);
    expect(await at(0.45)).toEqual([1]);
    expect(await at(0.49)).toEqual([1]);
    expect(await at(0.5)).toEqual([0]);
    expect(await at(0.45)).toEqual([0]);
  });

  it('shows on the canvas only the camera\'s tesserae, and another view\'s for one render', async () => {
    const { layer, serve, frame, requestRender } = harness({ camera: level0({ x: 0, y: 0, width: 800, height: 600 }), drawAtOnce: true });
    // A player window looking at the bottom right corner at a third: level 1.
    const player: TesseraView = { rect: { x: 2000, y: 1000, width: 1000, height: 1000 }, worldPerScreenPixel: 3 };
    layer.addDemandRegion(player);
    await frame();
    await serve();
    await frame();
    const visible = (): string[] => sprites(layer).filter(sprite => sprite.visible).map(sprite => sprite.label).sort();
    const canvas = visible();
    expect(canvas.every(key => key.startsWith('0/'))).toBe(true);
    expect(spriteOf(layer, '1/2/1')?.visible).toBe(false);

    requestRender.mockClear();
    const restore = layer.drawFor(player);
    // Its level's tesserae that meet its rect; the prefetch ring its region loaded is not drawn.
    expect(visible()).toEqual(['1/1/0', '1/1/1', '1/2/0', '1/2/1']);
    restore();
    expect(visible()).toEqual(canvas);
    expect(requestRender).not.toHaveBeenCalled();
  });

  it('draws a picture of the whole map from its own level, with tesserae kept loaded for it', async () => {
    const { layer, cache, serve, frame } = harness({ camera: level0({ x: 0, y: 0, width: 200, height: 150 }), drawAtOnce: true, picture: { width: 400, height: 300 } });
    await frame();
    await serve();
    await frame();
    // 2667 × 2000 of the map in 400 × 300 pixels: 6.7 world units a pixel, level 2.
    const picture = pictureView({ x: 0, y: 0, width: 3000, height: 2000 }, { width: 400, height: 300 })!;
    expect(cache.isReady('hash/2/0/0') && cache.isReady('hash/2/1/0')).toBe(true);
    expect(spriteOf(layer, '2/0/0')?.visible).toBe(false);
    const restore = layer.drawFor(picture);
    expect(sprites(layer).filter(sprite => sprite.visible).map(sprite => sprite.label).sort()).toEqual(['2/0/0', '2/1/0']);
    restore();
    expect(spriteOf(layer, '2/0/0')?.visible).toBe(false);
  });

  it('draws a picture whose tesserae have no sprite from the cached textures, and removes them after', async () => {
    const { layer, serve, frame, setCamera } = harness({ camera: level0({ x: 0, y: 0, width: 800, height: 600 }), drawAtOnce: true });
    await frame();
    await serve();
    setCamera(level0({ x: 2600, y: 1600, width: 300, height: 300 }));
    await frame();
    await serve();
    await frame();
    expect(spriteOf(layer, '0/0/0')).toBeUndefined();
    const restore = layer.drawFor(level0({ x: 0, y: 0, width: 400, height: 400 }));
    expect(spriteOf(layer, '0/0/0')?.visible).toBe(true);
    expect(spriteOf(layer, '0/0/0')?.alpha).toBe(1);
    restore();
    expect(spriteOf(layer, '0/0/0')).toBeUndefined();
  });

  it('keeps every part of the map on screen drawn under a camera zoomed far out on a corner', async () => {
    const rect = { x: 2900, y: 1900, width: 4000, height: 3000 };
    const { layer, serve, frame } = harness({ camera: { rect, worldPerScreenPixel: 8 }, drawAtOnce: true });
    await frame();
    await serve();
    await frame();
    const drawnOver = (ref: TesseraRef | null): boolean => !!ref && (spriteOf(layer, tesseraKey(ref))?.visible === true || drawnOver(parentTessera(pyramid, ref)));
    const overview = visibleTesserae(pyramid, pyramid.overview, rect, 0);
    expect(overview.length).toBeGreaterThan(0);
    expect(overview.filter(ref => !drawnOver(ref))).toEqual([]);
  });

  it('draws at once under reduced motion', async () => {
    const { layer, serve, frame } = harness({ camera: level0({ x: 0, y: 0, width: 500, height: 500 }), drawAtOnce: true });
    await frame();
    await serve();
    expect(sprites(layer).every(sprite => sprite.alpha === 1)).toBe(true);
  });

  it('requests the union of every demand region, and stops once a region ends', async () => {
    const { layer, requested, serve, frame, pending } = harness();
    await frame();
    await serve();
    const end = layer.addDemandRegion(level0({ x: 0, y: 0, width: 100, height: 100 }));
    layer.addDemandRegion(level0({ x: 2900, y: 1900, width: 100, height: 100 }));
    await frame();
    expect(requested()).toEqual(expect.arrayContaining(['0/0/0', '0/5/3']));
    end();
    await frame();
    const open = pending.filter(p => !p.signal.aborted).map(p => tesseraKey(p.ref));
    expect(open).toContain('0/5/3');
    expect(open).not.toContain('0/0/0');
  });

  it('aborts requests for tesserae no longer wanted, never the overview\'s', async () => {
    const { pending, frame, setCamera } = harness({ camera: level0({ x: 0, y: 0, width: 300, height: 300 }) });
    await frame();
    const overview = pending.slice();
    setCamera(level0({ x: 2900, y: 1900, width: 100, height: 100 }));
    await frame();
    expect(overview.every(p => !p.signal.aborted)).toBe(true);
    setCamera({ rect: { x: 0, y: 0, width: 3000, height: 2000 }, worldPerScreenPixel: 8 });
    await frame();
    expect(overview.every(p => !p.signal.aborted)).toBe(true);
  });

  it('aborts open requests of the camera\'s old place when it moves', async () => {
    const { pending, serve, frame, setCamera } = harness({ camera: level0({ x: 0, y: 0, width: 300, height: 300 }) });
    await frame();
    await serve(ref => ref.level === pyramid.overview);
    const near = pending.filter(p => p.ref.level === 0);
    expect(near.length).toBeGreaterThan(0);
    setCamera(level0({ x: 2900, y: 1900, width: 100, height: 100 }));
    await frame();
    expect(near.every(p => p.signal.aborted)).toBe(true);
  });

  it('resolves whenReady once the view\'s tesserae are opaque, or at its timeout', async () => {
    const { layer, serve, frame } = harness({ drawAtOnce: true });
    let ready = false;
    void layer.whenReady(level0({ x: 0, y: 0, width: 600, height: 600 }), 5000).then(() => { ready = true; });
    await frame();
    expect(ready).toBe(false);
    await serve();
    await frame();
    expect(ready).toBe(true);

    let timedOut = false;
    void layer.whenReady(level0({ x: 2500, y: 1500, width: 400, height: 400 }), 100).then(() => { timedOut = true; });
    await vi.advanceTimersByTimeAsync(120);
    expect(timedOut).toBe(true);
  });

  it('counts a view drawn where opaque finer tesserae cover it, without its own level\'s tesserae', async () => {
    const { layer, serve, frame, requested } = harness({ camera: level0({ x: 0, y: 0, width: 800, height: 600 }), drawAtOnce: true });
    await frame();
    await serve();
    await frame();
    expect(requested()).not.toContain('2/0/0');
    let ready = false;
    void layer.whenReady({ rect: { x: 0, y: 0, width: 500, height: 500 }, worldPerScreenPixel: 8 }, 5000).then(() => { ready = true; });
    await Promise.resolve();
    expect(ready).toBe(true);
  });

  it('leaves no texture, sprite or open request when destroyed', async () => {
    const { layer, cache, pending, serve, frame } = harness({ camera: level0({ x: 0, y: 0, width: 600, height: 600 }) });
    await frame();
    await serve(ref => ref.level === pyramid.overview);
    const textures = sprites(layer).map(sprite => sprite.texture);
    expect(textures.length).toBeGreaterThan(0);
    layer.destroy();
    expect(cache.size).toBe(0);
    expect(textures.every(texture => texture.destroyed)).toBe(true);
    expect(layer.container.destroyed).toBe(true);
    expect(pending.every(p => p.signal.aborted)).toBe(true);
  });

  it('never asks a source for a level finer than it serves, drawing the coarser one in its place', async () => {
    const h = harness({ camera: level0({ x: 0, y: 0, width: 1200, height: 800 }), finestSide: 1500 });
    await h.serve();
    const levels = new Set(h.requested().map((key) => Number(key.split('/')[0])));
    expect(Math.min(...levels)).toBe(1);
    expect(sprites(h.layer).length).toBeGreaterThan(0);
    expect(sprites(h.layer).every((sprite) => !sprite.label.startsWith('0/'))).toBe(true);
    h.layer.destroy();
  });
});

describe('viewportCamera', () => {
  it('reads the visible world rect and world units per device pixel', () => {
    const camera = viewportCamera({ left: 100, top: 50, worldScreenWidth: 400, worldScreenHeight: 300, scale: { x: 2 } }, { resolution: 2 });
    expect(camera()).toEqual({ rect: { x: 100, y: 50, width: 400, height: 300 }, worldPerScreenPixel: 0.25 });
    expect(viewportCamera({ left: 0, top: 0, worldScreenWidth: 0, worldScreenHeight: 0, scale: { x: 1 } }, { resolution: 1 })()).toBeNull();
  });

  it('counts at most the pixel ratio a device picks levels by (a tablet\'s 1.5)', () => {
    const viewport = { left: 100, top: 50, worldScreenWidth: 800, worldScreenHeight: 600, scale: { x: 0.5 } };
    expect(viewportCamera(viewport, { resolution: 2 })()?.worldPerScreenPixel).toBe(1);
    expect(viewportCamera(viewport, { resolution: 2 }, 1.5)()?.worldPerScreenPixel).toBeCloseTo(1 / 0.75);
    expect(viewportCamera(viewport, { resolution: 1 }, 1.5)()?.worldPerScreenPixel).toBe(2);
  });
});
