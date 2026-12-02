// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Container, Ticker, type Application, type EventSystem } from 'pixi.js';
import { Viewport } from 'pixi-viewport';
import { MapViewLayers } from '../../src/app/pixi/MapViewLayers';
import { MAP_LAYER_Z } from '../../src/app/pixi/mapLayerOrder';
import { LiquidLayer } from '../../src/app/pixi/liquids/LiquidLayer';
import { FloorGhost } from '../../src/app/pixi/levels/FloorGhost';
import { MapContentsFade } from '../../src/app/pixi/levels/MapContentsFade';
import { MosaicCanvas } from '../../src/app/pixi/mosaicCanvas/MosaicCanvas';
import type { MosaicCanvasOpener } from '../../src/app/pixi/mosaicCanvas/mosaicCanvasTypes';
import type { MapVideoMode } from '../../src/app/pixi/mosaicCanvas/video/mapVideoPlayback';
import { PictureCapture } from '../../src/app/pixi/picture/PictureCapture';
import { createViewAtlasStore } from '../../src/app/storeFactory';
import { createInMemoryApp } from '../mocks/inMemoryVault';

/** The system's reduced-motion query, which the test flips: on, the map shows its poster; off, a loading map pauses. */
function reducedMotionQuery(): { matches: boolean; change(matches: boolean): void } {
  const listeners = new Set<() => void>();
  const query = {
    matches: true,
    addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
    change(matches: boolean): void {
      query.matches = matches;
      for (const listener of listeners) listener();
    },
  };
  vi.stubGlobal('matchMedia', () => query);
  return query;
}

async function mapImageOn(viewport: Viewport): Promise<MosaicCanvas> {
  const opener: MosaicCanvasOpener = { open: vi.fn(), tessera: vi.fn(), overview: vi.fn(), window: vi.fn(), close: vi.fn(), reportUnshown: vi.fn(), onRestart: vi.fn(() => () => undefined) };
  const image = new MosaicCanvas({ service: opener, viewport, ticker: new Ticker(), renderer: null, requestRender: vi.fn() });
  await image.load({ kind: 'none', width: 800, height: 600 });
  viewport.addChildAt(image.layer, 0);
  return image;
}

/** The layers of a map view over a PIXI renderer that draws nothing, with the view's own map image and grid. */
async function view(): Promise<{ layers: MapViewLayers; viewport: Viewport; app: Application; mapImage: MosaicCanvas; store: ReturnType<typeof createViewAtlasStore> }> {
  const canvas = document.body.appendChild(document.createElement('canvas'));
  const events = { domElement: canvas } as unknown as EventSystem;
  const renderer = { name: 'canvas', gl: { isContextLost: () => false }, runners: { contextChange: { add: vi.fn(), remove: vi.fn() } }, resolution: 1, canvas, events, render: vi.fn() };
  const viewport = new Viewport({ screenWidth: 800, screenHeight: 600, events });
  viewport.sortableChildren = true;
  const stage = new Container();
  stage.addChild(viewport);
  const app = { renderer, stage, canvas, ticker: new Ticker() } as unknown as Application;
  const obsApp = createInMemoryApp().app;
  const store = createViewAtlasStore(obsApp, `map-view-layers-${Math.random()}`);
  store.getState().setPersistenceEnabled(false);
  const mapImage = await mapImageOn(viewport);
  const grid = new Container({ label: 'grid' });
  viewport.addChild(grid);
  const layers = new MapViewLayers({
    app: () => app,
    viewport: () => viewport,
    canvas: () => canvas,
    store,
    obsApp,
    pictures: new PictureCapture({ camera: () => viewport, renderGmFrame: () => undefined }),
    stays: (layer) => layer === mapImage.layer || layer === grid,
  });
  return { layers, viewport, app, mapImage, store };
}

function liquidLayers(viewport: Container): Container[] {
  return viewport.children.filter((child) => child.label === 'liquids');
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('the layers of a map view', () => {
  it('puts the liquids right above the map image at their z order, and above the next map image without a second layer', async () => {
    reducedMotionQuery();
    const { layers, viewport, mapImage } = await view();
    const destroyed = vi.spyOn(LiquidLayer.prototype, 'destroy');

    layers.placeOnMap(mapImage);
    const [liquids] = liquidLayers(viewport);
    expect(liquids?.zIndex).toBe(MAP_LAYER_Z.liquids);
    expect(viewport.getChildIndex(liquids!)).toBe(viewport.getChildIndex(mapImage.layer) + 1);

    // Another scene's map image takes the old one's place.
    viewport.removeChild(mapImage.layer);
    const next = await mapImageOn(viewport);
    layers.placeOnMap(next);
    expect(liquidLayers(viewport)).toEqual([liquids]);
    expect(viewport.getChildIndex(liquids!)).toBe(viewport.getChildIndex(next.layer) + 1);
    expect(destroyed).not.toHaveBeenCalled();
    layers.destroy();
  });

  it('hands the map\'s play mode to the map image, the liquids and every player, and a later player starts with it', async () => {
    const motion = reducedMotionQuery();
    const { layers, mapImage } = await view();
    const told: string[] = [];
    vi.spyOn(mapImage, 'setVideoMode').mockImplementation((mode) => void told.push(`map:${mode}`));
    vi.spyOn(LiquidLayer.prototype, 'setMode').mockImplementation((mode) => void told.push(`liquids:${mode}`));
    const effects = { setMode: (mode: MapVideoMode): void => void told.push(`effects:${mode}`) };
    layers.placeOnMap(mapImage);
    layers.playWithMap(effects);

    const stop = layers.watchPlayback(mapImage);
    expect(told).toEqual(['effects:pause', 'map:poster', 'liquids:poster', 'effects:poster']);

    // Motion allowed, and the scene still loading: everything pauses.
    motion.change(false);
    expect(told.slice(4)).toEqual(['map:pause', 'liquids:pause', 'effects:pause']);
    const later: MapVideoMode[] = [];
    layers.playWithMap({ setMode: (mode) => void later.push(mode) });
    expect(later).toEqual(['pause']);

    stop();
    motion.change(true);
    expect(told).toHaveLength(7);
    layers.destroy();
  });

  it('measures what moves with the map by the view: null before the stage has a ticker', async () => {
    reducedMotionQuery();
    const { layers, app } = await view();
    expect(layers.playback()?.ticker).toBe(app.ticker);
    (app as { ticker: Ticker | null }).ticker = null;
    expect(layers.playback()).toBeNull();
  });

  it('shows the GM\'s screen overlays over the map, leaves them out in table mode, and takes one off again', async () => {
    reducedMotionQuery();
    const { layers, app, store } = await view();
    const overlay = new Container();
    const remove = layers.addScreenOverlay(overlay);
    expect(overlay.parent).toBe(app.stage);
    expect(overlay.renderable).toBe(true);
    layers.showScreenOverlays(false);
    expect(overlay.renderable).toBe(false);
    layers.showScreenOverlays(true);

    store.getState().enterTableMode();
    const late = new Container();
    layers.addScreenOverlay(late);
    expect(late.renderable).toBe(false);

    remove();
    layers.showScreenOverlays(false);
    expect(overlay.parent).toBeNull();
    expect(overlay.renderable).toBe(true);
  });

  it('destroys the fade of the map\'s contents, the floor ghost and the liquids once each, in that order', async () => {
    reducedMotionQuery();
    const { layers, mapImage } = await view();
    const order: string[] = [];
    vi.spyOn(MapContentsFade.prototype, 'destroy').mockImplementation(() => void order.push('fade'));
    vi.spyOn(FloorGhost.prototype, 'destroy').mockImplementation(() => void order.push('ghost'));
    vi.spyOn(LiquidLayer.prototype, 'destroy').mockImplementation(() => void order.push('liquids'));
    layers.placeOnMap(mapImage);
    layers.showFloorGhost('ground');
    layers.fadeContents(true);

    layers.destroy();
    layers.destroy();

    expect(order).toEqual(['fade', 'ghost', 'liquids']);
  });

  it('destroys only what the view made', async () => {
    reducedMotionQuery();
    const { layers } = await view();
    const fade = vi.spyOn(MapContentsFade.prototype, 'destroy');
    const ghost = vi.spyOn(FloorGhost.prototype, 'destroy');
    const liquids = vi.spyOn(LiquidLayer.prototype, 'destroy');
    layers.destroy();
    expect([fade, ghost, liquids].map((spy) => spy.mock.calls.length)).toEqual([0, 0, 0]);
  });
});
