// @vitest-environment jsdom
import { Container, Text, Texture, type Application, type EventSystem, type Ticker } from 'pixi.js';
import { Viewport } from 'pixi-viewport';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setPlayerTokenSource } from '../../src/app/characters/playerTokens';
import type { GridSystem } from '../../src/app/grid/GridSystem';
import { TokenRenderer } from '../../src/app/pixi/TokenRenderer';
import { withPlayerAudience } from '../../src/app/resources/playerAudience';
import { AssetService } from '../../src/app/services/AssetService';
import { DEFAULT_SETTINGS } from '../../src/app/services/atlasSettings';
import { createViewAtlasStore } from '../../src/app/storeFactory';
import type { Character } from '../../src/app/types';
import type { CollectionSettings } from '../../src/app/types/collectionSettingsTypes';
import { EventEmitter } from '../../src/app/utils/typedEmitter';
import { viewAudience } from '../helpers/viewAudience';
import { createInMemoryApp } from '../mocks/inMemoryVault';
import { stubJsdomGraphics } from '../mocks/jsdomGraphics';
import { HP } from '../mocks/resourceFixtures';

interface Slots { getResourceSlots(): ReadonlyArray<{ key: string }> }
interface Huds { getTokenUIs(): Record<string, Slots>; playerHuds: { of(id: string): Slots | undefined } | null }

const GRID = 70;
let tokens: TokenRenderer;
let store: ReturnType<typeof createViewAtlasStore>;
let destroy: () => void;
let players = new Set<string>();
let tellOwners: () => void = () => undefined;

const hero = (more: Partial<Character> = {}): Character => ({
  id: 'hero', kind: 'character', name: 'Hero', imagePath: '', x: 140, y: 140, size: 1, resources: { hp: { current: 7, max: 10 } }, ...more,
});
const place = (token: Character): void => store.setState((state) => ({ objects: { ...state.objects, tokens: { hero: token } } }));
const huds = (): Huds => (tokens as unknown as { uiManager: Huds }).uiManager;
/** The bars the GM's canvas draws for the players (session view), and the player window's copy. */
const barsShown = (): { canvas: string[]; window: string[] } => {
  tokens.getPlayerViewLayers(DEFAULT_SETTINGS.localPlayerView);
  return {
    canvas: huds().getTokenUIs().hero!.getResourceSlots().map(({ key }) => key),
    window: huds().playerHuds?.of('hero')?.getResourceSlots().map(({ key }) => key) ?? [],
  };
};

beforeEach(async () => {
  const restoreGraphics = stubJsdomGraphics();
  vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() } as unknown as MediaQueryList);
  vi.spyOn(Text.prototype, 'getLocalBounds').mockReturnValue({ width: 60, height: 16 } as ReturnType<Text['getLocalBounds']>);
  vi.spyOn(AssetService.prototype, 'getCollectionForMap').mockReturnValue('default');
  vi.spyOn(AssetService.prototype, 'getCollectionSettings').mockReturnValue({ resources: [withPlayerAudience(HP, 'party')] } as unknown as CollectionSettings);
  players = new Set();
  setPlayerTokenSource({
    isPlayers: ({ id }) => id !== undefined && players.has(id), isCharacter: () => false,
    subscribe: (listener) => { tellOwners = listener; return () => { tellOwners = () => undefined; }; },
  });
  const { app } = createInMemoryApp({ files: {} });
  const events = { domElement: document.createElement('canvas') } as unknown as EventSystem;
  const viewport = new Viewport({ screenWidth: 800, screenHeight: 600, worldWidth: 2000, worldHeight: 2000, events });
  store = createViewAtlasStore(app, `resources-follow-side-${Math.random()}`);
  store.setState({ persistenceEnabled: false, mapPath: 'atlas-vtt/collections/default/maps/cave.atlasmap', grid: { ...store.getState().grid, size: GRID } });
  const bus = new EventEmitter();
  const audience = viewAudience(store, bus);
  const grid = { getOptions: () => ({ type: 'square', size: GRID, offsetX: 0, offsetY: 0 }), snapToCellCenter: (x: number, y: number) => ({ x, y }), snapTokenCenter: (x: number, y: number) => ({ x, y }) } as unknown as GridSystem;
  tokens = new TokenRenderer(app, viewport, grid, vi.fn(), store, bus, audience.audience, 'test-view');
  tokens.setPixiApp({
    ticker: { add: vi.fn(), remove: vi.fn() } as unknown as Ticker,
    canvas: document.createElement('canvas'),
    renderer: { generateTexture: vi.fn(() => new Texture()), texture: { initSource: vi.fn() } },
  } as unknown as Application);
  place(hero());
  await vi.waitFor(() => { expect(tokens.getTokenSprites().hero).toBeInstanceOf(Container); });
  // Session view: the canvas shows what the players see
  store.getState().setGMView(false);
  destroy = () => { tokens.destroy(); audience.audience.destroy(); viewport.destroy({ children: true }); restoreGraphics(); };
});

afterEach(() => { destroy(); setPlayerTokenSource(null); vi.restoreAllMocks(); });

describe('bars shown to one side only', () => {
  it('come and go as the GM gives the token another side', async () => {
    expect(barsShown()).toEqual({ canvas: [], window: [] });
    place(hero({ side: 'players' }));
    await vi.waitFor(() => { expect(barsShown()).toEqual({ canvas: ['hp'], window: ['hp'] }); });
    place(hero({ side: 'opponents' }));
    await vi.waitFor(() => { expect(barsShown()).toEqual({ canvas: [], window: [] }); });
  });

  it('come and go as a token without a side gains or loses its sight', async () => {
    place(hero({ vision: { enabled: true } }));
    await vi.waitFor(() => { expect(barsShown()).toEqual({ canvas: ['hp'], window: ['hp'] }); });
    place(hero({ vision: { enabled: false } }));
    await vi.waitFor(() => { expect(barsShown()).toEqual({ canvas: [], window: [] }); });
  });

  it('come and go as the token is given to a player or taken back', () => {
    players.add('hero');
    tellOwners();
    expect(barsShown()).toEqual({ canvas: ['hp'], window: ['hp'] });
    players.delete('hero');
    tellOwners();
    expect(barsShown()).toEqual({ canvas: [], window: [] });
  });
});
