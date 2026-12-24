// @vitest-environment jsdom
import { Container, Text, Texture, type Application, type EventSystem, type Ticker } from 'pixi.js';
import { Viewport } from 'pixi-viewport';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GridSystem } from '../../src/app/grid/GridSystem';
import { tokensPicture } from '../../src/app/pixi/picture/viewPictureParts';
import { TokenRenderer } from '../../src/app/pixi/TokenRenderer';
import { computeTokenPixelSize, tokenUIScale } from '../../src/app/pixi/token-renderer/tokenSizing';
import { AssetService } from '../../src/app/services/AssetService';
import { createViewAtlasStore } from '../../src/app/storeFactory';
import type { Character } from '../../src/app/types';
import type { CollectionSettings } from '../../src/app/types/collectionSettingsTypes';
import { EventEmitter } from '../../src/app/utils/typedEmitter';
import { picturesOf, playersFrame } from '../helpers/pictures';
import { viewAudience } from '../helpers/viewAudience';
import { createInMemoryApp } from '../mocks/inMemoryVault';
import { stubJsdomGraphics } from '../mocks/jsdomGraphics';
import { FRAME } from '../mocks/playerFrameSource';

interface Harness {
  tokens: TokenRenderer;
  viewport: Viewport;
  destroy(): void;
}

let current: Harness | undefined;
afterEach(() => {
  current?.destroy();
  current = undefined;
  vi.restoreAllMocks();
});

const GRID = 70;
const dragon = (size: number, more: Partial<Character> = {}): Character => ({
  id: 'dragon',
  kind: 'character',
  name: 'Dragon',
  imagePath: '',
  x: 140,
  y: 140,
  size,
  conditions: ['poisoned'],
  ...more,
});

async function setup(size: number, more: Partial<Character> = {}): Promise<Harness> {
  const restoreGraphics = stubJsdomGraphics();
  // Reduced motion: the hover card opens at full reveal (scale === cardScale) immediately.
  vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() } as unknown as MediaQueryList);
  vi.spyOn(Text.prototype, 'getLocalBounds').mockReturnValue({ width: 60, height: 16 } as ReturnType<Text['getLocalBounds']>);
  vi.spyOn(AssetService.prototype, 'getCollectionForMap').mockReturnValue('default');
  vi.spyOn(AssetService.prototype, 'getCollectionSettings').mockReturnValue({
    conditions: [{ id: 'poisoned', name: 'Poisoned', color: '#27ae60' }],
  } as unknown as CollectionSettings);

  const { app } = createInMemoryApp({ files: {} });
  const events = { domElement: document.createElement('canvas') } as unknown as EventSystem;
  const viewport = new Viewport({ screenWidth: 800, screenHeight: 600, worldWidth: 2000, worldHeight: 2000, events });
  const store = createViewAtlasStore(app, `hover-card-player-${Math.random()}`);
  store.setState({
    persistenceEnabled: false,
    mapPath: 'atlas-vtt/collections/default/maps/cave.atlasmap',
    grid: { ...store.getState().grid, size: GRID },
  });
  const bus = new EventEmitter();
  const audience = viewAudience(store, bus);
  const grid = {
    getOptions: () => ({ type: 'square', size: GRID, offsetX: 0, offsetY: 0 }),
    snapToCellCenter: (x: number, y: number) => ({ x, y }),
    snapTokenCenter: (x: number, y: number) => ({ x, y }),
  } as unknown as GridSystem;

  const tokens = new TokenRenderer(app, viewport, grid, vi.fn(), store, bus, audience.audience, 'test-view');
  tokens.setPixiApp({
    ticker: { add: vi.fn(), remove: vi.fn() } as unknown as Ticker,
    canvas: document.createElement('canvas'),
    renderer: { generateTexture: vi.fn(() => new Texture()), texture: { initSource: vi.fn() } },
  } as unknown as Application);

  store.setState((state) => ({ objects: { ...state.objects, tokens: { dragon: dragon(size, more) } } }));
  await vi.waitFor(() => {
    expect(tokens.getTokenSprites().dragon).toBeInstanceOf(Container);
  });

  const harness: Harness = {
    tokens,
    viewport,
    destroy: () => {
      tokens.destroy();
      audience.audience.destroy();
      viewport.destroy({ children: true });
      restoreGraphics();
    },
  };
  current = harness;
  return harness;
}

/** The condition hover card container inside a token UI container (`TokenUIRenderer` -> `TokenConditionsUI` -> `ConditionHoverPanel`). */
function conditionCardOf(tokenUIContainer: Container): Container {
  const conditions = tokenUIContainer.children.at(-1);
  if (!(conditions instanceof Container) || !(conditions.children[1] instanceof Container)) {
    throw new Error('Expected condition hover card container in token UI');
  }
  return conditions.children[1];
}

/** Captures a players' frame at `frameScale` and reads the players' hover card and the GM's hover card during the frame. */
function captureCard(h: Harness, frameScale: number): { playerVisible: boolean; gmVisible: boolean; gmScale: number } {
  const pictures = picturesOf({ tokens: tokensPicture(h.tokens) });
  return pictures.capture(playersFrame({ ...FRAME, scale: frameScale }), () => {
    const uiLayer = h.viewport.children.find((child) => child.visible && child.zIndex === 100 && child.eventMode === 'none') as Container | undefined;
    if (!uiLayer || !(uiLayer.children[0] instanceof Container)) {
      throw new Error('Expected visible player token UI layer during players frame');
    }
    const gmLayer = h.viewport.children.find((child) => !child.visible && child.zIndex === 100 && child.eventMode === 'passive') as Container | undefined;
    if (!gmLayer || !(gmLayer.children[0] instanceof Container)) {
      throw new Error('Expected hidden GM token UI layer during players frame');
    }
    const playerCard = conditionCardOf(uiLayer.children[0]);
    const gmCard = conditionCardOf(gmLayer.children[0]);
    return { playerVisible: playerCard.visible, gmVisible: gmCard.visible, gmScale: gmCard.scale.x };
  });
}

function zoomGmTo(h: Harness, zoom: number): void {
  h.viewport.scale.set(zoom);
  h.viewport.emit('zoomed', { viewport: h.viewport, type: 'wheel' });
}

describe('token condition hover card in the player window', () => {
  it('stays hidden in the player window when the GM hovers a token on the map, while showing tooltip-sized on the GM canvas', async () => {
    const h = await setup(3);
    expect(tokenUIScale(computeTokenPixelSize(GRID, 3))).toBeGreaterThan(2);

    h.tokens.pointer.hover('dragon', undefined);

    const atGmZoom1 = captureCard(h, 0.5);
    zoomGmTo(h, 3);
    const atGmZoom3 = captureCard(h, 0.5);

    expect(atGmZoom1.playerVisible).toBe(false);
    expect(atGmZoom3.playerVisible).toBe(false);
    expect(atGmZoom1.gmVisible).toBe(true);
    expect(atGmZoom3.gmVisible).toBe(true);
    expect(atGmZoom1.gmScale).toBeCloseTo(1);
    expect(atGmZoom3.gmScale).toBeCloseTo(1 / 3);
  });

  it('keeps condition hover cards hidden for Medium and Huge tokens in the player window while ring badges still scale with the token', async () => {
    const medium = await setup(1);
    medium.tokens.pointer.hover('dragon', undefined);
    const mediumCard = captureCard(medium, 0.75);
    const mediumRingScale = (medium.viewport.children.find((child) => child.zIndex === 100 && child.eventMode === 'none') as Container)
      .children[0]!.children.at(-1)!.children[0]!.children[0]!.scale.x;
    medium.destroy();
    current = undefined;

    const huge = await setup(3);
    huge.tokens.pointer.hover('dragon', undefined);
    const hugeCard = captureCard(huge, 0.75);
    const hugeRingScale = (huge.viewport.children.find((child) => child.zIndex === 100 && child.eventMode === 'none') as Container)
      .children[0]!.children.at(-1)!.children[0]!.children[0]!.scale.x;

    expect(mediumCard.playerVisible).toBe(false);
    expect(hugeCard.playerVisible).toBe(false);
    expect(hugeRingScale).toBeGreaterThan(mediumRingScale * 2);
  });

  it('stays hidden in the player window across player zoom changes before and during GM token hover', async () => {
    const h = await setup(3);

    expect(captureCard(h, 0.5).playerVisible).toBe(false);
    captureCard(h, 2);

    h.tokens.pointer.hover('dragon', undefined);
    expect(captureCard(h, 2).playerVisible).toBe(false);
    expect(captureCard(h, 0.25).playerVisible).toBe(false);
  });
});
