// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Point, Texture, type Application, type EventSystem, type FederatedPointerEvent } from 'pixi.js';
import { Viewport } from 'pixi-viewport';
import { EventEmitter } from '../../../src/app/utils/typedEmitter';
import { TokenRenderer } from '../../../src/app/pixi/token-renderer';
import { PinRenderer } from '../../../src/app/pixi/PinRenderer';
import { AnnotationsRenderer } from '../../../src/app/pixi/annotations/AnnotationsRenderer';
import { FogOfWarRenderer } from '../../../src/app/pixi/fog/FogOfWarRenderer';
import { MapPointer } from '../../../src/app/pixi/pointer/MapPointer';
import { listenToViewport } from '../../../src/app/pixi/pointer/viewportPointer';
import { AssetService } from '../../../src/app/services/AssetService';
import { createViewAtlasStore } from '../../../src/app/storeFactory';
import type { GridSystem } from '../../../src/app/grid/GridSystem';
import { createInMemoryApp } from '../../mocks/inMemoryVault';
import { stubJsdomGraphics } from '../../mocks/jsdomGraphics';
import { viewAudience } from '../../helpers/viewAudience';

vi.mock('../../../src/app/react/root/ContextMenuContext', () => ({
  openContextMenuGlobal: vi.fn(),
  closeContextMenuGlobal: vi.fn(),
}));

// jsdom has no 2D canvas, so glyphs cannot be rasterised here.
vi.mock('../../../src/app/pixi/utils/lucideIconTexture', () => ({
  createLucideIconTexture: vi.fn(async () => new Texture()),
}));
vi.mock('../../../src/app/pixi/utils/pinIconTexture', () => ({
  createPinIconTexture: vi.fn(() => new Texture()),
}));

type ViewStore = ReturnType<typeof createViewAtlasStore>;

const GRID = 70;
const snap = (x: number, y: number): { x: number; y: number } => ({ x, y });
const gridSystem = {
  getOptions: () => ({ type: 'square', size: GRID, offsetX: 0, offsetY: 0 }),
  snapToCellCenter: snap,
  snapTokenCenter: snap,
} as unknown as GridSystem;

/**
 * The view as the app builds it: the map's pointer, which claims presses on pins, tokens and
 * badges, listens first; the pin, fog and drawing renderers come after it, the token renderer only
 * once the first map brings a grid.
 */
describe('Presses with the note pin tool', () => {
  let viewport: Viewport;
  let store: ViewStore;
  let eventBus: EventEmitter;
  let pins: PinRenderer;
  let drawing: AnnotationsRenderer;
  let fog: FogOfWarRenderer;
  let tokens: TokenRenderer;
  let stopPointer: () => void;
  let restoreGraphics: () => void;
  let placed: ReturnType<typeof vi.fn>;
  /** PIXI hands every press the same pooled event object. */
  let pooled: FederatedPointerEvent;

  const press = (x: number, y: number): void => {
    Object.assign(pooled, { global: new Point(x, y) });
    viewport.emit('pointerdown', pooled);
    viewport.emit('pointerup', pooled);
  };

  beforeEach(() => {
    restoreGraphics = stubJsdomGraphics();
    (AssetService as unknown as { instance: AssetService | null }).instance = null;
    const { app } = createInMemoryApp({ files: { 'Inn.md': '# Inn' } });
    const events = { domElement: document.createElement('canvas') } as unknown as EventSystem;
    viewport = new Viewport({ screenWidth: 800, screenHeight: 600, worldWidth: 2000, worldHeight: 2000, events });
    store = createViewAtlasStore(app, 'pin-press-view');
    store.getState().setPersistenceEnabled(false);
    store.getState().setMapPath('maps/world.atlasmap');
    eventBus = new EventEmitter();

    const pointer = new MapPointer({ store, gmView: () => true, placing: () => false });
    stopPointer = listenToViewport(pointer, viewport, document.createElement('canvas'));
    const { audience } = viewAudience(store, eventBus);
    pins = new PinRenderer(viewport, eventBus, store, audience);
    pointer.attach('pins', pins.pointerLayer(() => undefined));
    fog = new FogOfWarRenderer(viewport, { canvas: createEl('canvas') } as unknown as Application, eventBus as never, store, () => null, audience);
    drawing = new AnnotationsRenderer({ viewport, store, grid: () => null, audience });
    tokens = new TokenRenderer(app, viewport, gridSystem, vi.fn(), store, eventBus, audience, 'pin-press-view');
    tokens.setPixiApp({
      ticker: { add: vi.fn(), remove: vi.fn(), lastTime: 0 },
      canvas: document.createElement('canvas'),
      renderer: { generateTexture: vi.fn(() => new Texture()) },
    } as unknown as Application);
    pointer.attach('tokens', tokens.pointer);

    placed = vi.fn();
    eventBus.on('canvas-click', placed);
    pooled = { button: 0, pointerId: 1, pointerType: 'mouse', global: new Point(0, 0), stopPropagation: vi.fn(), preventDefault: vi.fn() } as unknown as FederatedPointerEvent;
    store.getState().addNotePin(100, 100, 'Inn.md');
    store.getState().setActiveTool('note-pin');
  });

  afterEach(() => {
    stopPointer();
    tokens.destroy();
    drawing.destroy();
    fog.destroy();
    pins.destroy();
    viewport.destroy();
    restoreGraphics();
  });

  it('places no pin on a pin, which takes the press itself', () => {
    press(100, 100);
    expect(placed).not.toHaveBeenCalled();
  });

  it('places a pin on the first press after one a pin took', () => {
    press(100, 100);
    press(500, 400);
    expect(placed).toHaveBeenCalledTimes(1);
    expect(placed).toHaveBeenLastCalledWith(expect.objectContaining({ worldX: 500, worldY: 400 }));
  });

  it('places a pin on every press on the open map, whatever tool took the press before', () => {
    store.getState().setActiveTool('move');
    press(100, 100);
    store.getState().setActiveTool('note-pin');
    for (let index = 0; index < 5; index++) press(400 + index * 40, 300);
    expect(placed).toHaveBeenCalledTimes(5);
  });

  it('draws no stroke on a pin, and one on the first press after it', () => {
    store.getState().setDrawTool({ mode: 'pen' });
    store.getState().setActiveTool('draw');
    press(100, 100);
    expect(store.getState().objects.drawings).toEqual({});
    press(500, 400);
    expect(Object.keys(store.getState().objects.drawings)).toHaveLength(1);
  });

  it('draws no stroke on a pin with a Draw tool that was in hand when the view was built', () => {
    drawing.destroy();
    store.getState().setDrawTool({ mode: 'pen' });
    store.getState().setActiveTool('draw');
    // Built with the tool in hand, it listens at once: still after the map's pointer.
    drawing = new AnnotationsRenderer({ viewport, store, grid: () => null, audience: viewAudience(store).audience });
    press(500, 400);
    press(100, 100);
    expect(Object.keys(store.getState().objects.drawings)).toHaveLength(1);
  });

  it('paints no fog on a pin, and some on the first press after it', () => {
    store.getState().setActiveTool('fog');
    press(100, 100);
    expect(store.getState().objects.fog).toEqual({});
    press(500, 400);
    expect(Object.keys(store.getState().objects.fog)).toHaveLength(1);
  });
});
