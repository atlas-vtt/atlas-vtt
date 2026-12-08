import '../setup/obsidianDom';
import { Container, RenderTexture, type WebGLRenderer } from 'pixi.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FogCoverageCache } from '../../src/app/fog/FogCoverageCache';
import { DEFAULT_FOG_EDGE } from '../../src/app/fog/fogEdge';
import { FogPicture } from '../../src/app/pixi/fog/FogPicture';
import { deviceProfile } from '../../src/app/platform/deviceProfile';
import { createTestRenderer } from '../../src/app/pixi/lighting/engine/__tests__/gpuTestUtils';
import { createViewAtlasStore } from '../../src/app/storeFactory';
import type { FogBrushStroke, FogOperation, FogRectangleFill } from '../../src/app/types/fogTypes';
import { createInMemoryApp } from '../mocks/inMemoryVault';
import { megabytes, meterCanvases, meterTextures } from '../helpers/fogMemoryMeter';

/**
 * What the fog holds in canvases and textures, at rest and while an edit fades, and what one small
 * brush stroke uploads, for a small, a large and a huge map, with the default edge.
 */

type FogPictureApp = ConstructorParameters<typeof FogPicture>[0]['app'];

interface FogBytes {
  readonly rest: { readonly canvas: number; readonly texture: number };
  readonly fade: { readonly canvas: number; readonly texture: number };
  /** Bytes uploaded from the stroke's first step to the fog it leaves. */
  readonly stroke: number;
  /** The fog texture's texels. */
  readonly texels: number;
  /** Main-thread milliseconds of a stroke's step, on average, and of the edit that commits it. */
  readonly ms: { readonly step: number; readonly commit: number };
}

const rect = (id: string, timestamp: number, x: number, y: number, width: number, height: number, isErasing = false): FogRectangleFill =>
  ({ id, timestamp, kind: 'fog', type: 'rectangle', x, y, width, height, isErasing });

const cleanups: Array<() => void> = [];
afterEach(() => {
  while (cleanups.length) cleanups.pop()!();
  vi.restoreAllMocks();
});

async function measure(width: number, height: number): Promise<FogBytes> {
  const renderer: WebGLRenderer = await createTestRenderer(128);
  const view = new Container();
  const target = RenderTexture.create({ width: 128, height: 128 });
  const render = (): void => renderer.render({ container: view, target, clear: true });
  // The target is held before the meters start: what they count is the fog's
  render();
  const textures = meterTextures(renderer.gl);
  const canvases = meterCanvases();
  const cx = Math.round(width / 2);
  const cy = Math.round(height / 2);
  const cover = rect('cover', 1, 0, 0, width, height);
  const room = rect('room', 2, cx - 300, cy - 300, 600, 600, true);
  const store = createViewAtlasStore(createInMemoryApp().app, 'fog-memory');
  store.getState().setPersistenceEnabled(false);
  const setFog = (fog: Record<string, FogOperation>): void => store.setState((state) => ({ objects: { ...state.objects, fog } }));
  store.setState({ mapPath: 'maps/a.atlasmap', isMapLoading: false, isGMView: false, isPlayerView: true });
  setFog({ cover, room });
  const picture = new FogPicture({
    layer: view,
    app: { renderer, canvas: renderer.canvas } as unknown as FogPictureApp,
    store,
    mapRect: () => ({ x: 0, y: 0, width, height }),
    coverage: new FogCoverageCache(),
    showsPlayers: () => true,
  });
  cleanups.push(() => {
    picture.destroy();
    target.destroy(true);
    textures.stop();
    renderer.destroy();
  });
  picture.sprite.visible = true;
  picture.setEdge(DEFAULT_FOG_EDGE);
  render();
  const rest = { canvas: canvases.held(), texture: textures.held() };

  const points = [0, 1, 2, 3, 4, 5].map((step) => ({ x: cx - 120 + step * 40, y: cy }));
  const brush = (count: number): FogBrushStroke => ({ id: 'brush', timestamp: 3, kind: 'fog', type: 'brush', isErasing: false, brushRadius: 30, points: points.slice(0, count) });
  const before = textures.uploaded();
  let stepping = 0;
  for (let count = 1; count <= points.length; count++) {
    const start = performance.now();
    picture.drawStroke(brush(count));
    stepping += performance.now() - start;
    render();
  }
  setFog({ cover, room, brush: brush(points.length) });
  const committing = performance.now();
  picture.drawCommitted(true);
  const commit = performance.now() - committing;
  render();
  const stroke = textures.uploaded() - before;

  // The stroke has settled once the task that ended it has; then the room is hidden again, an edit, which fades
  await Promise.resolve();
  setFog({ cover, brush: brush(points.length) });
  picture.drawCommitted(true);
  render();
  expect(picture.fading).toBe(true);
  const fade = { canvas: canvases.held(), texture: textures.held() };
  picture.endFade();
  const { pixelWidth, pixelHeight } = picture.sprite.texture.source;
  return { rest, fade, stroke, texels: pixelWidth * pixelHeight, ms: { step: stepping / points.length, commit } };
}

describe.each([
  { width: 2000, height: 2000 },
  { width: 7000, height: 11000 },
  { width: 20000, height: 20000 },
])('the fog of a $width x $height map', ({ width, height }) => {
  it('holds its canvas and texture within the budget at rest, the changed part more while an edit fades, and uploads only what a stroke changed', async () => {
    const bytes = await measure(width, height);
    console.info(`[fogMemory] ${width} x ${height}: at rest canvas ${megabytes(bytes.rest.canvas)} MB, texture ${megabytes(bytes.rest.texture)} MB; during a fade canvas ${megabytes(bytes.fade.canvas)} MB, texture ${megabytes(bytes.fade.texture)} MB; one small brush stroke uploads ${megabytes(bytes.stroke)} MB; a stroke's step takes ${bytes.ms.step.toFixed(1)} ms, its commit ${bytes.ms.commit.toFixed(1)} ms`);
    expect(bytes.rest.texture).toBe(bytes.texels * 4);
    expect(bytes.texels).toBeLessThanOrEqual(deviceProfile().budgets.fogCanvasPixels);
    expect(bytes.fade.texture).toBeGreaterThan(bytes.rest.texture);
    // At rest the fog holds its canvas alone, and a fade only the part an edit changed: a room of 600 px and its edge
    // Canvases let go of keep a pixel each
    expect(bytes.rest.canvas).toBeLessThanOrEqual(bytes.texels * 4 + 16);
    expect(bytes.fade.canvas - bytes.rest.canvas).toBeLessThanOrEqual(0.5e6);
    expect(bytes.fade.texture - bytes.rest.texture).toBeLessThanOrEqual(0.5e6);
    expect(bytes.stroke).toBeGreaterThan(0);
    // The stroke's box and its edge, at most 160 by 60 canvas pixels, for each of its six steps and the fog it leaves
    expect(bytes.stroke).toBeLessThanOrEqual(7 * 160 * 60 * 4);
  });
});
