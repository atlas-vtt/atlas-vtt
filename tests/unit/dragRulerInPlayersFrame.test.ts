// @vitest-environment jsdom
import { Container, Text, Texture, Ticker, type Application, type EventSystem } from 'pixi.js';
import { Viewport } from 'pixi-viewport';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GridSystem } from '../../src/app/grid/GridSystem';
import { tokensPicture } from '../../src/app/pixi/picture/viewPictureParts';
import { TokenRenderer } from '../../src/app/pixi/TokenRenderer';
import { labelScale } from '../../src/app/pixi/utils/measureLabelLayout';
import { createViewAtlasStore } from '../../src/app/storeFactory';
import type { Character } from '../../src/app/types';
import { EventEmitter } from '../../src/app/utils/typedEmitter';
import { picturesOf, playersFrame } from '../helpers/pictures';
import { viewAudience } from '../helpers/viewAudience';
import { createInMemoryApp } from '../mocks/inMemoryVault';
import { stubJsdomGraphics } from '../mocks/jsdomGraphics';
import { FRAME } from '../mocks/playerFrameSource';

const GRID = 70;
/** The TV's fixed scale: the players' frame does not follow the GM's zoom. */
const TV_SCALE = 1;
const hero: Character = { id: 'hero', kind: 'character', name: 'Hero', imagePath: '', x: 105, y: 105, size: 1 };

let cleanup: (() => void) | undefined;
afterEach(() => {
  cleanup?.();
  cleanup = undefined;
  vi.restoreAllMocks();
});

/** The ruler as one reads it: its label's size and place, world units, and its path's scale (its strokes are drawn in screen pixels). */
interface RulerReading { labelScale: number; labelX: number; labelY: number; pathScale: number }

async function setup(): Promise<{ tokens: TokenRenderer; viewport: Viewport; read: () => RulerReading }> {
  const restoreGraphics = stubJsdomGraphics();
  vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() } as unknown as MediaQueryList);
  vi.spyOn(Text.prototype, 'getLocalBounds').mockReturnValue({ width: 60, height: 16 } as ReturnType<Text['getLocalBounds']>);
  const { app } = createInMemoryApp({ files: {} });
  const events = { domElement: document.createElement('canvas') } as unknown as EventSystem;
  // On a ticker of its own that never runs, so a move is shown as it comes (`FrameMoves`).
  const viewport = new Viewport({ screenWidth: 800, screenHeight: 600, worldWidth: 2000, worldHeight: 2000, events, ticker: new Ticker() });
  const store = createViewAtlasStore(app, `drag-ruler-frame-${Math.random()}`);
  store.setState({ persistenceEnabled: false, activeTool: 'select', mapPath: 'atlas-vtt/collections/default/maps/cave.atlasmap', grid: { ...store.getState().grid, size: GRID } });
  const bus = new EventEmitter();
  const audience = viewAudience(store, bus);
  const grid = {
    getOptions: () => ({ type: 'square', size: GRID, offsetX: 0, offsetY: 0 }),
    snapToCellCenter: (x: number, y: number) => ({ x, y }),
    snapTokenCenter: (x: number, y: number) => ({ x: (Math.floor(x / GRID) + 0.5) * GRID, y: (Math.floor(y / GRID) + 0.5) * GRID }),
  } as unknown as GridSystem;
  const tokens = new TokenRenderer(app, viewport, grid, vi.fn(), store, bus, audience.audience, 'test-view');
  tokens.setPixiApp({
    ticker: { add: vi.fn(), remove: vi.fn() } as unknown as Ticker,
    canvas: document.createElement('canvas'),
    renderer: { generateTexture: vi.fn(() => new Texture()), texture: { initSource: vi.fn() } },
  } as unknown as Application);
  store.setState((state) => ({ objects: { ...state.objects, tokens: { hero } } }));
  await vi.waitFor(() => expect(tokens.getTokenSprites().hero).toBeInstanceOf(Container));
  cleanup = (): void => {
    tokens.destroy();
    audience.audience.destroy();
    viewport.destroy({ children: true });
    restoreGraphics();
  };
  const label = viewport.getChildByLabel('drag-ruler-label')!.getChildByLabel('measure-label')!;
  const line = viewport.getChildByLabel('drag-ruler-path')!.getChildByLabel('measure-line', true)!;
  const read = (): RulerReading => ({
    labelScale: label.scale.x, labelX: label.position.x, labelY: label.position.y,
    pathScale: line.scale.x,
  });
  return { tokens, viewport, read };
}

/** Sets the GM's zoom and drags the hero three cells right at it, through the view's pointer, holding it there. */
function dragAtZoom(tokens: TokenRenderer, viewport: Viewport, zoom: number): void {
  viewport.scale.set(zoom);
  viewport.position.set(0, 0);
  viewport.emit('zoomed', { viewport, type: 'wheel' });
  const screen = (x: number, y: number): { x: number; y: number } => viewport.toScreen(x, y);
  tokens.pointer.press('hero', { button: 0, shiftKey: false, altKey: false, ctrlKey: false, metaKey: false, global: screen(hero.x, hero.y), stopPropagation: vi.fn() } as never);
  for (const x of [hero.x + GRID, hero.x + 3 * GRID]) viewport.emit('pointermove', { global: screen(x, hero.y), buttons: 1 } as never);
}

function inPlayersFrame(tokens: TokenRenderer, read: () => RulerReading): RulerReading {
  return picturesOf({ tokens: tokensPicture(tokens) }).capture(playersFrame({ ...FRAME, scale: TV_SCALE }), read);
}

describe('the drag ruler in the players\' frame', () => {
  it('stands as large on the TV however far out the GM zooms, and as the GM\'s view needs it after the frame', async () => {
    const { tokens, viewport, read } = await setup();
    dragAtZoom(tokens, viewport, TV_SCALE);
    expect(read().labelScale).toBe(labelScale(GRID, TV_SCALE));
    const onTv = inPlayersFrame(tokens, read);
    cleanup?.();
    cleanup = undefined;

    const far = await setup();
    dragAtZoom(far.tokens, far.viewport, 0.25);
    const gm = far.read();
    expect(gm.labelScale).toBe(labelScale(GRID, 0.25));
    expect(gm.pathScale).toBeCloseTo(4);
    expect(inPlayersFrame(far.tokens, far.read)).toEqual(onTv);
    // The GM's own view keeps its ruler once the frame is taken.
    expect(far.read()).toEqual(gm);
  });
});
