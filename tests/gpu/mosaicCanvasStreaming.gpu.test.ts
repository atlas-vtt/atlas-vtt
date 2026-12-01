import { Container, Rectangle, Sprite, Texture, Ticker, WebGLRenderer } from 'pixi.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MosaicCanvasLayer, type TesseraSource } from '../../src/app/pixi/mosaicCanvas/MosaicCanvasLayer';
import { visibleTesserae, type TesseraView } from '../../src/app/pixi/mosaicCanvas/levelOfDetail';
import { pyramidOf, tesseraContentFrame, tesseraContentRect, tesseraSourceRect, type TesseraRef } from '../../src/app/pixi/mosaicCanvas/pyramid';
import { TesseraTextureCache } from '../../src/app/pixi/mosaicCanvas/tesseraTextureCache';

const WIDTH = 7000;
const HEIGHT = 11000;
const SCREEN = { width: 1920, height: 1080 };
const pyramid = pyramidOf(WIDTH, HEIGHT);

/** Each tessera a colour of its own, never near the renderer's black, with a stripe so a misplaced one shows. */
async function tesseraBitmap(ref: TesseraRef): Promise<ImageBitmap> {
  const rect = tesseraSourceRect(pyramid, ref);
  const canvas = new OffscreenCanvas(rect.width, rect.height);
  const context = canvas.getContext('2d')!;
  const hue = (ref.level * 97 + ref.col * 31 + ref.row * 57) % 360;
  context.fillStyle = `hsl(${hue}, 70%, 55%)`;
  context.fillRect(0, 0, rect.width, rect.height);
  context.fillStyle = `hsl(${(hue + 180) % 360}, 70%, 45%)`;
  context.fillRect(rect.width / 4, 0, 24, rect.height);
  return createImageBitmap(canvas);
}

/** The map's source; `delayFrames` holds each answer back that many calls of `advance`. */
function streamingMap(delayFrames: number): { source: TesseraSource; advance: () => void; answered: () => number; outstanding: () => number } {
  const waiting: Array<{ due: number; answer: () => void }> = [];
  let frame = 0;
  let answered = 0;
  let outstanding = 0;
  const source: TesseraSource = {
    key: 'streaming',
    pyramid,
    requestTessera: (ref, signal) => new Promise<ImageBitmap>((resolve, reject) => {
      outstanding++;
      const answer = (): void => {
        outstanding--;
        if (signal.aborted) return reject(new DOMException('aborted', 'AbortError'));
        answered++;
        void tesseraBitmap(ref).then(resolve, reject);
      };
      if (delayFrames === 0) answer();
      else waiting.push({ due: frame + delayFrames, answer });
    }),
  };
  const advance = (): void => {
    frame++;
    for (const entry of waiting.filter(item => item.due <= frame)) {
      waiting.splice(waiting.indexOf(entry), 1);
      entry.answer();
    }
  };
  return { source, advance, answered: () => answered, outstanding: () => outstanding };
}

/** A camera at `zoom` (screen pixels a world unit, resolution 1) whose top left corner is `x`, `y`. */
function cameraAt(x: number, y: number, zoom: number): TesseraView {
  return { rect: { x, y, width: SCREEN.width / zoom, height: SCREEN.height / zoom }, worldPerScreenPixel: 1 / zoom };
}

/** The camera that fits the whole map into the screen, centred. */
function wholeMap(): TesseraView {
  const zoom = Math.min(SCREEN.width / WIDTH, SCREEN.height / HEIGHT);
  return cameraAt((WIDTH - SCREEN.width / zoom) / 2, (HEIGHT - SCREEN.height / zoom) / 2, zoom);
}

/** The sprites the layer submits for drawing. */
function drawnSprites(layer: MosaicCanvasLayer): Sprite[] {
  return (layer.container.children as Container[]).flatMap(level => level.children.filter((child): child is Sprite => child instanceof Sprite && child.visible));
}

/**
 * The tiled map of 7,000 × 11,000 pixels on a 1920 × 1080 view: the tesserae it draws, that it never shows
 * a blank tessera while it streams, and that it draws the same pixels as its level's tesserae do once they
 * are in.
 */
describe('a large map streamed in tesserae', () => {
  let renderer: WebGLRenderer;

  beforeAll(async () => {
    renderer = new WebGLRenderer();
    await renderer.init({ ...SCREEN, antialias: false, background: 0x000000, resolution: 1, preserveDrawingBuffer: true });
  });

  afterAll(() => {
    renderer.destroy();
  });

  function setup(delayFrames: number, drawAtOnce: boolean, start: TesseraView): {
    layer: MosaicCanvasLayer;
    stage: Container;
    camera: { view: TesseraView };
    frame: () => Promise<void>;
    settle: (until: () => boolean) => Promise<void>;
    answered: () => number;
    outstanding: () => number;
    destroy: () => void;
  } {
    const ticker = new Ticker();
    const cache = new TesseraTextureCache({ ticker, renderer, requestRender: () => undefined });
    const map = streamingMap(delayFrames);
    const camera = { view: start };
    const layer = new MosaicCanvasLayer({ source: map.source, cache, ticker, requestRender: () => undefined, drawAtOnce: () => drawAtOnce, camera: () => camera.view });
    const stage = new Container();
    stage.addChild(layer.container);
    let time = 0;
    const frame = async (): Promise<void> => {
      map.advance();
      await new Promise(resolve => setTimeout(resolve, 0));
      ticker.update((time += 16));
      const { rect, worldPerScreenPixel } = camera.view;
      stage.scale.set(1 / worldPerScreenPixel);
      stage.position.set(-rect.x / worldPerScreenPixel, -rect.y / worldPerScreenPixel);
    };
    const settle = async (until: () => boolean): Promise<void> => {
      for (let step = 0; !until() && step < 2000; step++) await frame();
      // Two frames after: the fallbacks let go once the wanted tesserae are opaque.
      await frame();
      await frame();
      expect(until()).toBe(true);
    };
    const destroy = (): void => {
      layer.destroy();
      stage.destroy();
      cache.destroy();
      ticker.destroy();
    };
    return { layer, stage, camera, frame, settle, answered: map.answered, outstanding: map.outstanding, destroy };
  }

  /**
   * What the layer draws of the last of `views` once every tessera it asked for, its prefetch ring's too, is in
   * and uploaded; the camera comes through the views before it, each settled.
   */
  async function settledCount(...views: TesseraView[]): Promise<number> {
    const { layer, camera, settle, frame, outstanding, destroy } = setup(0, true, views[0]!);
    for (const view of views) {
      camera.view = view;
      let ready = false;
      void layer.whenReady(view, 60_000).then(() => { ready = true; });
      await settle(() => ready && outstanding() === 0);
    }
    for (let i = 0; i < 60; i++) await frame();
    const count = drawnSprites(layer).length;
    destroy();
    return count;
  }

  it('draws only the tesserae that meet the view', async () => {
    expect(await settledCount(cameraAt(2000, 3000, 1))).toBe(15);
    expect(await settledCount(wholeMap())).toBe(6);
    // Where level 0 gives way to a fresh view: its most tesserae in view, then level 1's.
    expect(await settledCount(cameraAt(1000, 2000, 0.5))).toBe(54);
    expect(await settledCount(cameraAt(1000, 2000, 0.49))).toBe(20);
    // Zoomed out from level 0 to just above where a view holding it lets it go: the most tesserae a view draws,
    // where a fresh view at that zoom draws level 1's.
    expect(await settledCount(cameraAt(1000, 2000, 1), cameraAt(1000, 2000, 0.421))).toBe(60);
    expect(await settledCount(cameraAt(1000, 2000, 0.421))).toBe(24);
    expect(await settledCount(cameraAt(1000, 2000, 1), cameraAt(1000, 2000, 0.42))).toBe(24);
  });

  function pixels(stage: Container): Uint8ClampedArray {
    renderer.render(stage);
    const context = new OffscreenCanvas(SCREEN.width, SCREEN.height).getContext('2d')!;
    context.drawImage(renderer.canvas, 0, 0);
    return context.getImageData(0, 0, SCREEN.width, SCREEN.height).data;
  }

  /** Pixels on the map where nothing is drawn: the renderer's black shows through. */
  function blanks(stage: Container, view: TesseraView): number {
    const data = pixels(stage);
    const zoom = 1 / view.worldPerScreenPixel;
    const left = Math.max(0, Math.ceil(-view.rect.x * zoom) + 2);
    const top = Math.max(0, Math.ceil(-view.rect.y * zoom) + 2);
    const right = Math.min(SCREEN.width, Math.floor((WIDTH - view.rect.x) * zoom) - 2);
    const bottom = Math.min(SCREEN.height, Math.floor((HEIGHT - view.rect.y) * zoom) - 2);
    let blank = 0;
    for (let y = top; y < bottom; y += 3) {
      for (let x = left; x < right; x += 3) {
        const i = (y * SCREEN.width + x) * 4;
        if (data[i]! < 16 && data[i + 1]! < 16 && data[i + 2]! < 16) blank++;
      }
    }
    return blank;
  }

  it('never shows a blank tessera during a fast pan and a fast zoom while tesserae arrive late', async () => {
    const start = cameraAt(2500, 500, 1);
    const { layer, stage, camera, frame, settle, answered, destroy } = setup(4, false, start);
    let ready = false;
    void layer.whenReady(start, 60_000).then(() => { ready = true; });
    await settle(() => ready);
    const before = answered();

    // Down the map at 700 screen pixels a frame, more than a tessera of the prefetch ring.
    const blanksSeen: number[] = [];
    for (let y = 500; y <= 9900; y += 700) {
      camera.view = cameraAt(2500, y, 1);
      await frame();
      blanksSeen.push(blanks(stage, camera.view));
    }
    // From the whole map in to twice the map's size and back out, about its centre.
    const zooms = Array.from({ length: 20 }, (_, i) => 0.1 * 20 ** (i / 19));
    for (const zoom of [...zooms, ...[...zooms].reverse()]) {
      camera.view = cameraAt(3500 - SCREEN.width / zoom / 2, 5500 - SCREEN.height / zoom / 2, zoom);
      await frame();
      blanksSeen.push(blanks(stage, camera.view));
    }
    expect(answered() - before).toBeGreaterThan(30);
    expect(blanksSeen).toEqual(blanksSeen.map(() => 0));
    destroy();
  });

  /** The view drawn from its level's tesserae alone, each a sprite as the layer places it. */
  async function reference(view: TesseraView, level: number): Promise<Uint8ClampedArray> {
    const stage = new Container();
    const grid = pyramid.levels[level]!;
    const container = new Container({ scale: { x: grid.scaleX, y: grid.scaleY } });
    stage.addChild(container);
    for (const ref of visibleTesserae(pyramid, level, view.rect, 0)) {
      const frame = tesseraContentFrame(pyramid, ref);
      const texture = new Texture({ source: Texture.from(await tesseraBitmap(ref)).source, frame: new Rectangle(frame.x, frame.y, frame.width, frame.height) });
      const content = tesseraContentRect(pyramid, ref);
      container.addChild(new Sprite({ texture, x: content.x, y: content.y }));
    }
    stage.scale.set(1 / view.worldPerScreenPixel);
    stage.position.set(-view.rect.x / view.worldPerScreenPixel, -view.rect.y / view.worldPerScreenPixel);
    const data = pixels(stage);
    stage.destroy({ children: true, texture: true, textureSource: true });
    return data;
  }

  it.each([
    ['zoomed in', cameraAt(2000, 3000, 1), 0],
    ['the whole map', wholeMap(), 3],
  ])('draws %s with the same pixels as its level\'s tesserae once they are in', async (_name, view, level) => {
    const { layer, stage, settle, destroy } = setup(0, true, view);
    let ready = false;
    void layer.whenReady(view, 60_000).then(() => { ready = true; });
    await settle(() => ready);
    const drawn = pixels(stage);
    const expected = await reference(view, level);
    let differing = 0;
    for (let i = 0; i < drawn.length; i++) if (Math.abs(drawn[i]! - expected[i]!) > 1) differing++;
    expect(differing).toBe(0);
    destroy();
  });
});
