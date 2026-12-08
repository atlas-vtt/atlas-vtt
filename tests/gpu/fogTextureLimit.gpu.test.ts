import { Container, RenderTexture, type WebGLRenderer } from 'pixi.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HARD_FOG_EDGE } from '../../src/app/fog/fogEdge';
import { fogCanvasSideWithin } from '../../src/app/fog/fogCanvasSize';
import { BelowFog } from '../../src/app/pixi/lighting/levels/BelowFog';
import { createTestRenderer } from '../../src/app/pixi/lighting/engine/__tests__/gpuTestUtils';
import { destroyTree } from '../../src/app/pixi/utils/destroyTree';
import { DESKTOP_BUDGETS } from '../../src/app/platform/deviceBudgets';
import type { FogOperation, FogRectangleFill } from '../../src/app/types/fogTypes';
import { BENCH_SIZE, fogPictureBench, type FogPictureBench } from '../helpers/fogPictureBench';

/**
 * The fog's canvas within the renderer's largest texture, which the renderer tells: a texture longer
 * than it is not uploaded, so a long map's fog would cover its revealed ground. And where an upload of
 * the fog fails all the same, the players see fog, not the map.
 */
const MAX_TEXTURE_SIZE = 0x0d33;
const BUDGET = { fogCanvasSide: DESKTOP_BUDGETS.fogCanvasSide, fogCanvasPixels: DESKTOP_BUDGETS.fogCanvasPixels };

const rect = (id: string, timestamp: number, x: number, y: number, width: number, height: number, isErasing = false): FogRectangleFill =>
  ({ id, timestamp, kind: 'fog', type: 'rectangle', x, y, width, height, isErasing });

interface MapShape {
  readonly width: number;
  readonly height: number;
}

/** The map covered, and a square of a tenth of its shorter side revealed in its middle. */
function revealedMiddle({ width, height }: MapShape): Record<string, FogOperation> {
  const side = Math.min(width, height) / 10;
  return { cover: rect('cover', 0, 0, 0, width, height), reveal: rect('reveal', 1, (width - side) / 2, (height - side) / 2, side, side, true) };
}

const benches: FogPictureBench[] = [];
const cleanups: Array<() => void> = [];
afterEach(() => {
  while (benches.length) benches.pop()!.destroy();
  while (cleanups.length) cleanups.pop()!();
  vi.restoreAllMocks();
});

/** Every WebGL 2 context tells `side` as its largest texture from now on. */
function tellTextureSide(side: number): void {
  const original = WebGL2RenderingContext.prototype.getParameter;
  vi.spyOn(WebGL2RenderingContext.prototype, 'getParameter').mockImplementation(function getParameter(this: WebGL2RenderingContext, name: number): unknown {
    return name === MAX_TEXTURE_SIZE ? side : Reflect.apply(original, this, [name]);
  });
}

function realTextureSide(renderer: WebGLRenderer): number {
  return renderer.gl.getParameter(renderer.gl.MAX_TEXTURE_SIZE) as number;
}

/** The red of the players' picture at the middle of a square of the world of `side` around a point: 255 the white map, 0 the fog. */
function redAt(b: FogPictureBench, x: number, y: number, side = 400): number {
  const middle = (BENCH_SIZE / 2 * BENCH_SIZE + BENCH_SIZE / 2) * 4;
  return b.pixels({ x: x - side / 2, y: y - side / 2, side })[middle]!;
}

/** The alpha of the canvas pixel under a world point of the bench's map. */
function canvasAlphaAt(canvas: HTMLCanvasElement, map: MapShape, x: number, y: number): number {
  const scale = canvas.width / (map.width + 400);
  return canvas.getContext('2d')!.getImageData(Math.floor((x + 200) * scale), Math.floor((y + 200) * scale), 1, 1).data[3]!;
}

const fogCanvas = (b: FogPictureBench): HTMLCanvasElement => b.picture.sprite.texture.source.resource as HTMLCanvasElement;

const SHAPES: ReadonlyArray<readonly [string, MapShape]> = [
  ['a square', { width: 30000, height: 30000 }],
  ['a map of 4:1', { width: 40000, height: 10000 }],
  ['a map of 20:1', { width: 100000, height: 5000 }],
  ['a map of 17,000 x 5,000', { width: 17000, height: 5000 }],
];

describe('the fog canvas within the renderer\'s largest texture', () => {
  it('shows the revealed square of a 17,000 x 5,000 map and hides the rest', async () => {
    const map = { width: 17000, height: 5000 };
    const b = await fogPictureBench({ map, fog: { cover: rect('cover', 0, 0, 0, 17000, 5000), reveal: rect('reveal', 1, 8000, 2000, 1000, 1000, true) }, edge: HARD_FOG_EDGE, canvasBudget: BUDGET });
    benches.push(b);
    const canvas = fogCanvas(b);
    expect(Math.max(canvas.width, canvas.height)).toBeLessThanOrEqual(fogCanvasSideWithin(realTextureSide(b.renderer), 0.5));
    expect(redAt(b, 8500, 2500)).toBe(255);
    expect(redAt(b, 4250, 2500)).toBe(0);
  });

  it.each(SHAPES)('fits %s at the renderer\'s own largest texture, and shows what is revealed', async (_name, map) => {
    const b = await fogPictureBench({ map, fog: revealedMiddle(map), edge: HARD_FOG_EDGE, canvasBudget: BUDGET });
    benches.push(b);
    const canvas = fogCanvas(b);
    console.info(`[fogTextureLimit] ${map.width} x ${map.height} at ${realTextureSide(b.renderer)}: canvas ${canvas.width} x ${canvas.height}`);
    expect(Math.max(canvas.width, canvas.height)).toBeLessThanOrEqual(fogCanvasSideWithin(realTextureSide(b.renderer), 0.5));
    expect(canvas.width * canvas.height).toBeLessThanOrEqual(BUDGET.fogCanvasPixels);
    expect(redAt(b, map.width / 2, map.height / 2)).toBe(255);
    expect(redAt(b, map.width / 20, map.height / 2)).toBe(0);
  });

  it.each(SHAPES)('fits %s where the renderer tells 16,384, and covers the whole map where the GPU refuses the texture', async (_name, map) => {
    tellTextureSide(16384);
    const b = await fogPictureBench({ map, fog: revealedMiddle(map), edge: HARD_FOG_EDGE, canvasBudget: BUDGET });
    benches.push(b);
    vi.restoreAllMocks();
    const canvas = fogCanvas(b);
    const longest = Math.max(canvas.width, canvas.height);
    console.info(`[fogTextureLimit] ${map.width} x ${map.height} told 16384: canvas ${canvas.width} x ${canvas.height}`);
    expect(longest).toBeLessThanOrEqual(fogCanvasSideWithin(16384, 0.5));
    expect(canvasAlphaAt(canvas, map, map.width / 2, map.height / 2)).toBe(0);
    expect(canvasAlphaAt(canvas, map, map.width / 20, map.height / 2)).toBe(255);
    // A texture longer than this GPU's largest is not uploaded: what the players see is fog
    const uploaded = longest <= realTextureSide(b.renderer);
    expect(redAt(b, map.width / 2, map.height / 2)).toBe(uploaded ? 255 : 0);
    expect(redAt(b, map.width / 20, map.height / 2)).toBe(0);
  });
});

describe('a fog upload that fails', () => {
  it('shows fog over the whole map, from the first picture on and after edits that reveal more', async () => {
    const map = { width: 3000, height: 2000 };
    const dropped: string[] = [];
    // A failed call leaves the texture as it was: here, as the uploads of every canvas fail
    for (const name of ['texImage2D', 'texSubImage2D'] as const) {
      const original = WebGL2RenderingContext.prototype[name] as (...args: unknown[]) => void;
      vi.spyOn(WebGL2RenderingContext.prototype, name).mockImplementation(function upload(this: WebGL2RenderingContext, ...args: unknown[]): void {
        if (args.at(-1) instanceof HTMLCanvasElement) dropped.push(name);
        else Reflect.apply(original, this, args);
      });
    }
    const fog = revealedMiddle(map);
    const b = await fogPictureBench({ map, fog, edge: HARD_FOG_EDGE });
    benches.push(b);
    expect(redAt(b, 1500, 1000)).toBe(0);
    b.edit({ ...fog, more: rect('more', 2, 200, 200, 600, 600, true) });
    b.picture.endFade();
    expect(redAt(b, 1500, 1000)).toBe(0);
    expect(redAt(b, 500, 500)).toBe(0);
    expect(dropped.length).toBeGreaterThan(0);
    // Once the texture could not be made, it stays fog until the canvas is sized anew, uploads that succeed or not
    vi.restoreAllMocks();
    b.edit({ ...fog, more: rect('more', 2, 200, 200, 600, 600, true), again: rect('again', 3, 2000, 200, 400, 400, true) });
    b.picture.endFade();
    expect(redAt(b, 2200, 400)).toBe(0);
  });
});

describe('the fog of a level below', () => {
  it.each(SHAPES)('fits %s within the renderer\'s largest texture and the device\'s budget', async (_name, map) => {
    const renderer = await createTestRenderer(BENCH_SIZE);
    const below = new BelowFog(() => undefined, renderer, BUDGET);
    const view = new Container();
    const target = RenderTexture.create({ width: BENCH_SIZE, height: BENCH_SIZE });
    cleanups.push(() => {
      below.destroy();
      target.destroy(true);
      destroyTree(view);
      renderer.destroy();
    });
    below.sync(revealedMiddle(map), map, 'a.atlasmap#below');
    view.addChild(below.view);
    const canvas = below.view.texture.source.resource as HTMLCanvasElement;
    expect(Math.max(canvas.width, canvas.height)).toBeLessThanOrEqual(fogCanvasSideWithin(realTextureSide(renderer), 0.5));
    expect(canvas.width * canvas.height).toBeLessThanOrEqual(BUDGET.fogCanvasPixels);
    const alphaAt = (x: number, y: number): number => {
      const side = 400;
      view.scale.set(BENCH_SIZE / side);
      view.position.set(-(x - side / 2) * view.scale.x, -(y - side / 2) * view.scale.y);
      renderer.render({ container: view, target, clear: true, clearColor: [0, 0, 0, 0] });
      return renderer.extract.pixels({ target }).pixels[(BENCH_SIZE / 2 * BENCH_SIZE + BENCH_SIZE / 2) * 4 + 3]!;
    };
    expect(alphaAt(map.width / 2, map.height / 2)).toBe(0);
    expect(alphaAt(map.width / 20, map.height / 2)).toBe(255);
  });
});
