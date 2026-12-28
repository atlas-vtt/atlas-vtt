// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, onTestFinished, vi } from 'vitest';
import {
  Container,
  Point,
  Sprite,
  Text,
  Texture,
  type Application,
  type EventSystem,
  type FederatedPointerEvent,
  Ticker,
} from 'pixi.js';
import { Viewport } from 'pixi-viewport';
import { EventEmitter } from '../../../src/app/utils/typedEmitter';
import { TokenRenderer } from '../../../src/app/pixi/token-renderer';
import { tokensPicture } from '../../../src/app/pixi/picture/viewPictureParts';
import { scenePicture } from '../../helpers/pictures';
import { AnnotationsRenderer } from '../../../src/app/pixi/annotations/AnnotationsRenderer';
import { auraBadgePoint } from '../../../src/app/measure/auraArea';
import { MeasureRenderer } from '../../../src/app/pixi/measure/MeasureRenderer';
import { PinRenderer } from '../../../src/app/pixi/PinRenderer';
import { isHandled } from '../../../src/app/pixi/utils/handledEvents';
import { MapPointer } from '../../../src/app/pixi/pointer/MapPointer';
import { listenToViewport } from '../../../src/app/pixi/pointer/viewportPointer';
import type { DoorPointer, WallToolPointer } from '../../../src/app/pixi/pointer/mapLayers';
import { FogOfWarRenderer } from '../../../src/app/pixi/fog/FogOfWarRenderer';
import { TokenStatblockLinkService } from '../../../src/app/services/TokenStatblockLinkService';
import { AssetService } from '../../../src/app/services/AssetService';
import { createViewAtlasStore } from '../../../src/app/storeFactory';
import { computeTokenPixelSize } from '../../../src/app/pixi/token-renderer/tokenSizing';
import { wearDefaultRing } from '../../helpers/defaultRing';
import { loadTokenRingTexture } from '../../../src/app/pixi/token-renderer/tokenRingTexture';
import { TextureCache } from '../../../src/app/pixi/token-renderer/TextureCache';
import { getHistoryStore } from '../../../src/app/stores/history';
import type { GridSystem } from '../../../src/app/grid/GridSystem';
import { createInMemoryApp } from '../../mocks/inMemoryVault';
import { DEFAULT_SETTINGS } from '../../../src/app/services/atlasSettings';
import { fogCoverage } from '../../../src/app/fog/fogCoverage';
import { fogRectangle } from '../../helpers/fogOperations';
import { stubJsdomGraphics } from '../../mocks/jsdomGraphics';
import { wirePlayerMeasurements } from '../../helpers/playerMeasureWiring';
import { viewAudience, type ViewAudience } from '../../helpers/viewAudience';
import type { LayerVisibility } from '../../../src/app/pixi/playerSafeFrame';
import { captureWithLayerVisibility } from '../../helpers/layerCapture';
import type { TokenEntity } from '../../../src/app/types';

const openContextMenuGlobal = vi.hoisted(() => vi.fn());
vi.mock('../../../src/app/react/root/ContextMenuContext', () => ({
  openContextMenuGlobal,
  closeContextMenuGlobal: vi.fn(),
}));


// jsdom has no 2D canvas, so SVG icons cannot be rasterised here.
vi.mock('../../../src/app/pixi/utils/lucideIconTexture', () => ({
  createLucideIconTexture: vi.fn(async () => new Texture()),
}));

const GOBLIN_IMAGE = 'atlas-vtt/collections/default/tokens/goblin.png';
const ORC_IMAGE = 'atlas-vtt/collections/default/tokens/orc.png';

type ViewStore = ReturnType<typeof createViewAtlasStore>;
type TickerCallback = (ticker: Pick<Ticker, 'deltaMS'>) => void;
type TokenInput = Parameters<ReturnType<ViewStore['getState']>['addTokens']>[0][number];

/** Records ticker callbacks so a test can advance animations frame by frame. */
class FakeTicker {
  private callbacks = new Set<TickerCallback>();
  /** Read by Motion's ticker driver as the frame time. */
  lastTime = 0;
  add(callback: TickerCallback): void {
    this.callbacks.add(callback);
  }
  remove(callback: TickerCallback): void {
    this.callbacks.delete(callback);
  }
  advance(deltaMS: number): void {
    this.lastTime += deltaMS;
    for (const callback of Array.from(this.callbacks)) callback({ deltaMS });
  }
  get size(): number {
    return this.callbacks.size;
  }
}

/** A left-button pointer event at screen position (x, y); the viewport is unzoomed, so screen = world. */
const pointerEvent = (x: number, y: number): FederatedPointerEvent =>
  ({
    button: 0,
    pointerId: 1,
    pointerType: 'mouse',
    global: new Point(x, y),
    stopPropagation: vi.fn(),
    preventDefault: vi.fn(),
  }) as unknown as FederatedPointerEvent;

/** The lighting tool, taking nothing unless told otherwise. */
const wallTool = (parts: Partial<WallToolPointer> = {}): WallToolPointer => ({
  pointerDown: () => false, pointerMove: () => undefined, pointerUp: () => undefined, pointerCancel: () => undefined, doubleClick: () => undefined,
  menuAt: () => true, openMenu: () => undefined, cursorAt: () => 'crosshair', busy: () => false, ...parts,
});
/** Door badges that open where `click` says. */
const doorBadges = (click: (x: number, y: number) => boolean): DoorPointer => ({ click, pressActsAt: () => false, menuHitTest: () => null, openMenu: () => undefined });

const token = (overrides: Partial<TokenInput> & { id: string }): TokenInput => ({
  x: 100,
  y: 100,
  size: 1,
  imagePath: GOBLIN_IMAGE,
  layer: 0,
  isHidden: false,
  rotation: 0,
  ...overrides,
});

describe('TokenRenderer Integration Tests', () => {
  let tokenRenderer: TokenRenderer;
  let viewport: Viewport;
  let store: ViewStore;
  let eventBus: EventEmitter;
  /** Whom the canvas is drawn for, with the peek key in the test's hand. */
  let view: ViewAudience;
  let ticker: FakeTicker;
  let gridSize: number;
  let selectionOverlayUpdater: ReturnType<typeof vi.fn>;
  let obsidianApp: ReturnType<typeof createInMemoryApp>['app'];
  let restoreGraphics: () => void;
  let emitVault: ReturnType<typeof createInMemoryApp>['emit'];
  let viewportPointerDownListeners: number;
  let pointer: MapPointer;
  let stopPointer: () => void;
  let isRendererDestroyed: boolean;
  let canvas: HTMLCanvasElement;

  const snapToCellCenter = (x: number, y: number): { x: number; y: number } => ({
    x: Math.floor(x / gridSize) * gridSize + gridSize / 2,
    y: Math.floor(y / gridSize) * gridSize + gridSize / 2,
  });
  const gridSystem = {
    getOptions: () => ({ type: 'square', size: gridSize, offsetX: 0, offsetY: 0 }),
    snapToCellCenter,
    snapTokenCenter: snapToCellCenter,
  } as unknown as GridSystem;

  const createRenderer = (): TokenRenderer => {
    const renderer = new TokenRenderer(
      obsidianApp,
      viewport,
      gridSystem,
      selectionOverlayUpdater,
      store,
      eventBus,
      view.audience,
      'test-view-id',
    );
    pointer.attach('tokens', renderer.pointer);
    renderer.setPixiApp({
      ticker,
      canvas,
      renderer: { generateTexture: vi.fn(() => new Texture()) },
    } as unknown as Application);
    return renderer;
  };

  const tokenGroup = (id: string): Container => tokenRenderer.getTokenSprites()[id] as Container;
  const tokenSprite = (id: string): Sprite => tokenGroup(id).getChildByLabel('tokenSprite') as Sprite;
  const waitForTokens = (...ids: string[]): Promise<void> =>
    vi.waitFor(() => {
      for (const id of ids) expect(tokenGroup(id)).toBeInstanceOf(Container);
    });

  beforeEach(() => {
    restoreGraphics = stubJsdomGraphics();
    (AssetService as unknown as { instance: AssetService | null }).instance = null;

    const vault = createInMemoryApp({ files: { [GOBLIN_IMAGE]: 'goblin-bytes', [ORC_IMAGE]: 'orc-bytes' } });
    obsidianApp = vault.app;
    emitVault = vault.emit;
    // The viewport only needs the event system's DOM element to bind wheel/pointer listeners.
    const events = { domElement: document.createElement('canvas') } as unknown as EventSystem;
    // On a ticker of its own that never runs, so a move is shown as it comes (`FrameMoves`).
    viewport = new Viewport({ screenWidth: 800, screenHeight: 600, worldWidth: 2000, worldHeight: 2000, events, ticker: new Ticker() });
    store = createViewAtlasStore(obsidianApp, 'test-view-id');
    // The map's pointer listens before every renderer, as the orchestrator builds it
    canvas = document.createElement('canvas');
    eventBus = new EventEmitter();
    view = viewAudience(store, eventBus);
    pointer = new MapPointer({ store, gmView: () => !view.audience.showsPlayers(), placing: () => false });
    stopPointer = listenToViewport(pointer, viewport, canvas);
    viewportPointerDownListeners = viewport.listenerCount('pointerdown');
    store.getState().setPersistenceEnabled(false);
    store.getState().setMapPath('maps/test.atlasmap');
    ticker = new FakeTicker();
    gridSize = 70;
    selectionOverlayUpdater = vi.fn();

    tokenRenderer = createRenderer();
    isRendererDestroyed = false;
  });

  const destroyRenderer = (): void => {
    if (isRendererDestroyed) return;
    isRendererDestroyed = true;
    tokenRenderer.destroy();
  };

  afterEach(() => {
    destroyRenderer();
    stopPointer();
    viewport.destroy();
    restoreGraphics();
  });

  it('reloads only changed token art and removes the vault listener on destroy', async () => {
    store.getState().addTokens([token({ id: 'goblin' })]);
    store.getState().addTokens([token({ id: 'orc', imagePath: ORC_IMAGE })]);
    await waitForTokens('goblin', 'orc');
    const previous = tokenSprite('goblin').texture;
    const untouched = tokenSprite('orc').texture;
    const file = obsidianApp.vault.getFileByPath(GOBLIN_IMAGE);
    expect(file).not.toBeNull();
    emitVault('modify', file);
    await vi.waitFor(() => expect(tokenSprite('goblin').texture).not.toBe(previous));
    expect(previous.destroyed).toBe(true);
    expect(tokenSprite('orc').texture).toBe(untouched);
    destroyRenderer();
    const reads = vi.spyOn(obsidianApp.vault, 'readBinary').mockClear();
    emitVault('modify', file);
    await Promise.resolve();
    expect(reads).not.toHaveBeenCalled();
    reads.mockRestore();
  });

  it('draws every ring anew when the GM picks another default ring, until the map closes', async () => {
    const wearing = [wearDefaultRing('atlas:iron')];
    onTestFinished(() => { for (const restore of wearing.reverse()) restore(); });
    store.getState().addTokens([token({ id: 'ringed' })]);
    await vi.waitFor(() => expect(tokenRenderer.getTokenSprites().ringed).toBeInstanceOf(Container));
    const ring = (): Container | null | undefined => tokenRenderer.getTokenSprites().ringed?.getChildByLabel('tokenRing', true);
    const iron = ring();
    expect(iron).toBeTruthy();

    wearing.push(wearDefaultRing('atlas:wood'));
    await vi.waitFor(() => expect(ring()).not.toBe(iron));
    expect(iron?.destroyed).toBe(true);

    const redraw = vi.spyOn(tokenRenderer, 'updateAllTokenSizes');
    tokenRenderer.destroy();
    wearing.push(wearDefaultRing('atlas:iron'), wearDefaultRing('atlas:wood'));
    await loadTokenRingTexture();
    await Promise.resolve();
    expect(redraw).not.toHaveBeenCalled();
  });

  it('loads tokens already present when the renderer is constructed', async () => {
    destroyRenderer();
    const existing = { ...token({ id: 'existing' }), kind: 'character' as const, name: 'Existing' };
    store.getState().addTokens([existing]);
    tokenRenderer = createRenderer();
    isRendererDestroyed = false;
    await waitForTokens('existing');
    expect(tokenSprite('existing').texture.label).toBe(GOBLIN_IMAGE);
  });

  it('applies statblock links to matching tokens and stops listening when destroyed', async () => {
    const file = await obsidianApp.vault.create('Goblin.md', '---\nname: Goblin\nhp: 12\n---\n');
    const cache = vi.spyOn(obsidianApp.metadataCache, 'getFileCache').mockImplementation(
      (candidate) => candidate.path === file.path ? { frontmatter: { name: 'Goblin', hp: 12, difficulty: 14 } } : null,
    );
    const links = TokenStatblockLinkService.getInstance(obsidianApp);
    const lookup = vi.spyOn(links, 'getStatblockLinkedToToken').mockResolvedValue(null);
    // The service is shared by every test and holds the first test's vault, so the note is read here.
    const record = vi.spyOn(links, 'readStatblockRecord').mockResolvedValue({ fields: { name: 'Goblin', hp: 12, difficulty: 14 } });
    const linked = { ...token({ id: 'linked' }), kind: 'character' as const, name: 'Old', overriddenMax: ['hp'] };
    store.getState().addTokens([linked]);
    const other = { ...token({ id: 'other', imagePath: ORC_IMAGE }), kind: 'character' as const, name: 'Other' };
    store.getState().addTokens([other]);
    await waitForTokens('linked', 'other');
    const listenerCount = links.listenerCount('link-changed');
    links.emit('link-changed', { type: 'linked', tokenImagePath: GOBLIN_IMAGE, statblockPath: file.path });
    // The link reads its statblock through the resolver first.
    await vi.waitFor(() => expect(store.getState().objects.tokens.linked).toMatchObject({ statblockPath: file.path, name: 'Goblin', difficulty: '14' }));
    expect(store.getState().objects.tokens.linked?.overriddenMax).toBeUndefined();
    expect(store.getState().objects.tokens.other).toMatchObject({ name: 'Other' });
    destroyRenderer();
    expect(links.listenerCount('link-changed')).toBe(listenerCount - 1);
    links.emit('link-changed', { type: 'unlinked', tokenImagePath: GOBLIN_IMAGE, statblockPath: null });
    expect(store.getState().objects.tokens.linked).toMatchObject({ statblockPath: file.path, name: 'Goblin' });
    lookup.mockRestore();
    record.mockRestore();
    cache.mockRestore();
  });

  describe('Token Creation/Destruction', () => {
    it('should create tokens when added to store', async () => {
      store.getState().addTokens([token({ id: 'token-1', ringColor: '#ff0000' })]);
      await waitForTokens('token-1');

      const group = tokenGroup('token-1');
      expect(group.parent).toBe(tokenRenderer.getTokenContainer());
      expect(tokenRenderer.getTokenContainer().parent).toBe(viewport);
      expect(group.position).toMatchObject({ x: 100, y: 100 });
      expect(tokenSprite('token-1').texture.label).toBe(GOBLIN_IMAGE);
    });

    it('should destroy tokens when removed from store', async () => {
      store.getState().addTokens([token({ id: 'token-1' })]);
      await waitForTokens('token-1');
      const group = tokenGroup('token-1');

      store.getState().removeObjects(['token-1']);

      // Gone from the renderer at once, still on the canvas while it fades out
      await vi.waitFor(() => expect(tokenRenderer.getTokenSprites()['token-1']).toBeUndefined());
      expect(group.destroyed).toBe(false);
      ticker.advance(0);
      ticker.advance(150);
      expect(group.alpha).toBeLessThan(1);
      expect(group.scale.x).toBeLessThan(1);

      ticker.advance(400);
      // Motion calls onComplete from a promise after the last frame
      await vi.waitFor(() => expect(group.destroyed).toBe(true));
      expect(tokenRenderer.getTokenContainer().children).not.toContain(group);
    });

    it('should handle multiple tokens', async () => {
      store.getState().addTokens([token({ id: 'token-1' })]);
      store.getState().addTokens([token({ id: 'token-2', x: 200, y: 200, size: 2, imagePath: ORC_IMAGE, rotation: 45 })]);
      await waitForTokens('token-1', 'token-2');

      expect(Object.keys(tokenRenderer.getTokenSprites())).toHaveLength(2);
      expect(tokenSprite('token-2').texture.label).toBe(ORC_IMAGE);
      expect(tokenSprite('token-2').rotation).toBeCloseTo(Math.PI / 4);
      expect(tokenSprite('token-1').width).toBeCloseTo(computeTokenPixelSize(70, 1));
      expect(tokenSprite('token-2').width).toBeCloseTo(computeTokenPixelSize(70, 2));
    });
  });

  describe('Map loads while tokens are loading', () => {
    const tokenGroups = (): Container[] =>
      tokenRenderer.getTokenContainer().children.filter((child) => child.label === 'tokenGroup');

    /** Holds every token image read until the returned function is called. */
    const holdImageReads = (): { reads: ReturnType<typeof vi.fn>; release: () => void } => {
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      const read = obsidianApp.vault.readBinary;
      const reads = vi.fn(async (file: Parameters<typeof read>[0]) => {
        await gate;
        return read(file);
      });
      obsidianApp.vault.readBinary = reads;
      return { reads, release };
    };

    it('shows a token once when its map loads again before its sprite finished, and never keeps destroyed art', async () => {
      const { reads, release } = holdImageReads();
      const holds = vi.spyOn(TextureCache.prototype, 'hold');
      onTestFinished(() => holds.mockRestore());
      store.getState().addTokens([token({ id: 'goblin' })]);
      await vi.waitFor(() => expect(reads).toHaveBeenCalledTimes(1));

      // The same scene loads again, e.g. when a restored player view switches scenes on startup:
      // its token asks for the art while the first read is under way, and shares that read
      eventBus.emit('map-loaded');
      await vi.waitFor(() => expect(holds).toHaveBeenCalledTimes(2));
      expect(reads).toHaveBeenCalledTimes(1);
      release();
      await waitForTokens('goblin');
      await vi.waitFor(() => expect(tokenGroups()).toEqual([tokenGroup('goblin')]));
      // The load the new map left behind shared its art, and let go of it without destroying it
      expect(tokenSprite('goblin').texture.source).not.toBeNull();

      // Switching to a scene without the goblin frees its art, which nothing may still show
      store.getState().clearMapState();
      store.getState().addTokens([token({ id: 'orc', imagePath: ORC_IMAGE })]);
      eventBus.emit('map-loaded');
      await waitForTokens('orc');

      expect(tokenGroups()).toEqual([tokenGroup('orc')]);
      expect(tokenSprite('orc').texture.source).not.toBeNull();
    });

    it('discards a sprite that finishes loading after the view switched to another scene and back', async () => {
      const { reads, release } = holdImageReads();
      store.getState().addTokens([token({ id: 'goblin' })]);
      await vi.waitFor(() => expect(reads).toHaveBeenCalledTimes(1));

      store.getState().clearMapState();
      eventBus.emit('map-loaded');
      store.getState().addTokens([token({ id: 'goblin' })]);
      eventBus.emit('map-loaded');
      release();
      await waitForTokens('goblin');

      await vi.waitFor(() => expect(tokenGroups()).toEqual([tokenGroup('goblin')]));
      expect(tokenSprite('goblin').texture.source).not.toBeNull();
    });

    it('builds nothing and reports no error when the view closes while a token\'s art loads', async () => {
      const { reads, release } = holdImageReads();
      const errors = vi.spyOn(console, 'error');
      onTestFinished(() => errors.mockRestore());
      store.getState().addTokens([token({ id: 'goblin' })]);
      await vi.waitFor(() => expect(reads).toHaveBeenCalledTimes(1));
      const container = tokenRenderer.getTokenContainer();

      // A view folded into another closes in the middle of its scene's load: the orchestrator tears down
      // the token renderer, then the viewport
      destroyRenderer();
      viewport.destroy();
      viewport = new Viewport({ screenWidth: 800, screenHeight: 600, events: { domElement: document.createElement('canvas') } as unknown as EventSystem });
      release();
      await vi.waitFor(() => expect(reads).toHaveBeenCalledTimes(1));
      await new Promise((resolve) => setTimeout(resolve, 50));

      expect(errors).not.toHaveBeenCalled();
      expect(container.children.filter((child) => child.label === 'tokenGroup')).toEqual([]);
    });
  });

  describe('Instance Badges', () => {
    const badgeOf = (id: string): Container | null => tokenGroup(id).getChildByLabel('instanceBadge');

    it('should number tokens spawned after the map loaded as soon as their sprites exist', async () => {
      // The first load redraws every badge once all sprites exist; later spawns must not depend on that.
      store.getState().addTokens([token({ id: 'goblin-1' })]);
      await waitForTokens('goblin-1');

      store.getState().addTokens([token({ id: 'goblin-2', x: 200 }), token({ id: 'goblin-3', x: 300 }), token({ id: 'orc', imagePath: ORC_IMAGE })]);
      await waitForTokens('goblin-2', 'goblin-3', 'orc');

      for (const id of ['goblin-1', 'goblin-2', 'goblin-3']) expect(badgeOf(id)?.visible).toBe(true);
      expect(badgeOf('orc')?.visible ?? false).toBe(false);
    });
  });

  describe('Sizing on Grid Change', () => {
    it('should update all token sizes when grid size changes', async () => {
      store.getState().addTokens([token({ id: 'token-1', size: 2 })]);
      await waitForTokens('token-1');
      expect(tokenSprite('token-1').width).toBeCloseTo(computeTokenPixelSize(70, 2));

      gridSize = 100;
      tokenRenderer.updateAllTokenSizes();

      expect(tokenSprite('token-1').width).toBeCloseTo(computeTokenPixelSize(100, 2));
      expect(tokenSprite('token-1').height).toBeCloseTo(computeTokenPixelSize(100, 2));
    });
  });

  describe('Selection frame', () => {
    it('redraws the frame of a selected token at its new size when it is resized', async () => {
      store.getState().addTokens([token({ id: 'token-1' })]);
      await waitForTokens('token-1');
      store.setState({ selectedIds: ['token-1'] });
      const widthsWhenDrawn: number[] = [];
      selectionOverlayUpdater.mockImplementation(() => widthsWhenDrawn.push(tokenSprite('token-1').width));

      store.getState().updateToken('token-1', { size: 1.5 });

      await vi.waitFor(() => expect(widthsWhenDrawn.at(-1)).toBeCloseTo(computeTokenPixelSize(70, 1.5)));
    });
  });

  describe('Selection of a token that comes into view', () => {
    it('draws the frame and handles of a token selected before its sprite existed, as one that took stairs to the level the view follows it to', async () => {
      const levels = [
        { id: 'ground', name: 'Ground', elevation: { bottom: 0, top: 10 }, background: null },
        { id: 'upper', name: 'Upper', elevation: { bottom: 10, top: 20 }, background: null },
      ];
      store.setState({ levels, viewedLevel: 'ground' });
      store.getState().addTokens([token({ id: 'here' })]);
      await waitForTokens('here');
      // A token that just took the stairs up: on the level above, not shown yet
      const climber = { ...token({ id: 'climber', x: 300 }), kind: 'character' as const, name: 'Climber', level: 'upper' };
      store.setState((state) => ({ objects: { ...state.objects, tokens: { ...state.objects.tokens, climber } } }));
      const framedWithSprite: boolean[] = [];
      selectionOverlayUpdater.mockImplementation(() => framedWithSprite.push(tokenRenderer.getTokenSprites().climber instanceof Container));
      const handles = (): Container[] => (tokenRenderer as unknown as { uiManager: { getResizeUI(): { getHandles(): Container[] } | undefined } })
        .uiManager.getResizeUI()?.getHandles() ?? [];

      // As the drop does: the view follows the token, which stays selected
      store.getState().setViewedLevel('upper');
      store.getState().setSelection(['climber']);
      await waitForTokens('climber');

      await vi.waitFor(() => expect(framedWithSprite.at(-1)).toBe(true));
      // They stand above every token, in a layer that lies where the climber does
      const host = handles().find(({ visible }) => visible)?.parent;
      expect(host?.position).toMatchObject({ x: tokenGroup('climber').x, y: tokenGroup('climber').y });
    });
  });

  describe('Ring Color Update', () => {
    it('should update ring color when token ringColor changes', async () => {
      store.getState().addTokens([token({ id: 'token-1', ringColor: '#ff0000' })]);
      await waitForTokens('token-1');
      const ringBefore = tokenGroup('token-1').getChildByLabel('tokenRing', true);
      expect(ringBefore).not.toBeNull();

      store.getState().updateToken('token-1', { ringColor: '#00ff00' });

      await vi.waitFor(() => {
        const ringAfter = tokenGroup('token-1').getChildByLabel('tokenRing', true);
        expect(ringAfter).not.toBeNull();
        expect(ringAfter).not.toBe(ringBefore);
      });
      expect(ringBefore?.destroyed).toBe(true);
    });
  });

  describe('committed fog visibility', () => {
    const paint = fogRectangle({ x: 150, y: 0, width: 100, height: 400 });
    const wireFog = (): void => tokenRenderer.setFogCoverageProvider(() => fogCoverage(store.getState().objects.fog));
    const setFog = (covered = true): void => store.setState((state) => ({
      objects: { ...state.objects, fog: covered ? { paint } : {} },
    }));

    it('filters unlit session tokens and hits, refreshes on fog alone, and preserves GM view', async () => {
      wireFog();
      store.getState().addTokens([token({ id: 'covered', x: 200 })]);
      await waitForTokens('covered');
      setFog();
      expect(tokenGroup('covered').visible).toBe(true);
      store.getState().setGMView(false);
      expect(tokenGroup('covered').visible).toBe(false);
      expect(tokenRenderer.hitTestTokens(200, 100)).toBeNull();
      expect(tokenRenderer.visibleTokenIds()).toEqual([]);
      setFog(false);
      expect(tokenGroup('covered').visible).toBe(true);
      setFog();
      expect(tokenGroup('covered').visible).toBe(false);
      store.getState().setGMView(true);
      expect(tokenGroup('covered').visible).toBe(true);
    });

    it('filters a player frame without lighting, including nameplates, while preserving the GM canvas', async () => {
      wireFog();
      setFog();
      const named = { ...token({ id: 'covered', x: 200, kind: 'character', showNameplate: true }), name: 'Goblin' };
      store.getState().addTokens([named]);
      await waitForTokens('covered');
      const layers = tokenRenderer.getPlayerViewLayers({ ...DEFAULT_SETTINGS.localPlayerView, showTokenNameplates: true });
      expect(layers).toContainEqual({ layer: tokenGroup('covered'), visible: false });
      expect(layers.some(({ layer, visible }) => layer !== tokenGroup('covered') && visible === false)).toBe(true);
      expect(tokenGroup('covered').visible).toBe(true);
    });

    it('retains fog where no lighting is wired and applies it during an existing unlit peek', async () => {
      wireFog();
      setFog();
      store.getState().addTokens([token({ id: 'covered', x: 200 })]);
      await waitForTokens('covered');
      tokenRenderer.setPlayerSightProvider(() => undefined);
      view.peek(true);
      expect(tokenGroup('covered').visible).toBe(false);
      view.peek(false);
      expect(tokenGroup('covered').visible).toBe(true);
      store.getState().setGMView(false);
      tokenRenderer.setPlayerSightProvider(() => undefined);
      view.audience.refresh();
      expect(tokenGroup('covered').visible).toBe(false);
    });

    it('hides a held token at its displayed centre, and completes the drag', async () => {
      wireFog();
      setFog();
      store.getState().setGMView(false);
      store.getState().addTokens([token({ id: 'moving', x: 105, y: 105 })]);
      await waitForTokens('moving');
      viewport.emit('pointerdown', pointerEvent(105, 105));
      viewport.emit('pointermove', pointerEvent(120, 105));
      viewport.emit('pointermove', pointerEvent(180, 105));
      expect(tokenGroup('moving').x).toBe(180);
      // The store follows every move, so sight and footprints never trail the sprite.
      expect(store.getState().objects.tokens['moving']?.x).toBe(180);
      expect(tokenGroup('moving').visible).toBe(false);
      const rulerLayers = tokenRenderer.getPlayerViewLayers(DEFAULT_SETTINGS.localPlayerView).slice(-2);
      expect(rulerLayers).toHaveLength(2);
      expect(rulerLayers.every(({ layer, visible }) => !visible && !layer.visible)).toBe(true);
      viewport.emit('pointermove', pointerEvent(320, 105));
      expect(tokenGroup('moving').visible).toBe(true);
      viewport.emit('pointerup', pointerEvent(320, 105));
      ticker.advance(1000);
      expect(store.getState().objects.tokens['moving']?.x).toBe(tokenGroup('moving').x);
      expect(store.getState().objects.tokens['moving']?.x).toBeGreaterThan(250);
    });

    it.each(['release', 'cancel'])('finishes a covered drag on %s as one undo step', async (ending) => {
      wireFog();
      setFog();
      store.getState().setGMView(false);
      store.getState().addTokens([token({ id: 'moving', x: 105, y: 105 })]);
      await waitForTokens('moving');
      const history = getHistoryStore(store)!;
      const before = history.getState().pastStates.length;
      viewport.emit('pointerdown', pointerEvent(105, 105));
      viewport.emit('pointermove', pointerEvent(180, 105));
      expect(tokenGroup('moving').visible).toBe(false);
      if (ending === 'cancel') viewport.options.events.domElement.dispatchEvent(new Event('pointercancel'));
      else viewport.emit('pointerup', pointerEvent(180, 105));
      expect(store.getState().isDragging).toBe(false);
      expect(store.getState().objects.tokens.moving?.x).toBe(175);
      expect(history.getState().pastStates).toHaveLength(before + 1);
      expect(tokenGroup('moving').visible).toBe(false);
      history.getState().undo();
      await vi.waitFor(() => {
        ticker.advance(1000);
        expect(tokenGroup('moving').x).toBe(105);
      });
      expect(tokenGroup('moving').visible).toBe(true);
    });

    it('updates only the moving token outline while it glides', async () => {
      wireFog();
      setFog();
      const perceive = vi.fn((_id: string) => 'sensed' as const);
      tokenRenderer.setPlayerSightProvider(() => perceive);
      store.getState().addTokens([token({ id: 'moving', x: 100 })]);
      store.getState().addTokens([token({ id: 'stationary', x: 350 })]);
      await waitForTokens('moving', 'stationary');
      view.audience.refresh();
      store.getState().moveToken('moving', 120, 100);
      perceive.mockClear();
      ticker.advance(10);
      expect(perceive).toHaveBeenCalled();
      expect(perceive.mock.calls.every(([id]) => id === 'moving')).toBe(true);
    });

    it('uses the displayed centre while a token glides through fog and keeps the glide running', async () => {
      wireFog();
      setFog();
      store.getState().setGMView(false);
      store.getState().addTokens([token({ id: 'moving' })]);
      await waitForTokens('moving');
      store.getState().moveToken('moving', 300, 100);
      ticker.advance(30);
      expect(tokenGroup('moving').x).toBeGreaterThan(150);
      expect(tokenGroup('moving').x).toBeLessThan(250);
      expect(store.getState().objects.tokens['moving']?.x).toBe(300);
      expect(tokenGroup('moving').visible).toBe(false);
      ticker.advance(1000);
      expect(tokenGroup('moving').x).toBe(300);
      expect(tokenGroup('moving').visible).toBe(true);
      expect(ticker.size).toBe(0);
    });
  });

  describe('Movement', () => {
    it('should move the sprite when the token position changes in the store', async () => {
      store.getState().addTokens([token({ id: 'token-1' })]);
      await waitForTokens('token-1');

      store.getState().moveToken('token-1', 200, 240);

      // The sprite glides there: on its way after a frame, arrived once the glide has run out.
      await vi.waitFor(() => expect(ticker.size).toBe(1));
      ticker.advance(16);
      expect(tokenGroup('token-1').x).toBeGreaterThan(100);
      expect(tokenGroup('token-1').x).toBeLessThan(200);
      ticker.advance(1000);
      expect(tokenGroup('token-1').position).toMatchObject({ x: 200, y: 240 });
      expect(ticker.size).toBe(0);
    });
  });

  describe('Glides on a lit scene', () => {
    const lit = (): void => {
      store.getState().setSceneLighting({ enabled: true });
      tokenRenderer.setPlayerSightProvider(() => undefined);
    };

    it('puts a token the players may not have seen in its place at once, so its way there shows nothing', async () => {
      store.getState().addTokens([token({ id: 'monster' })]);
      await waitForTokens('monster');
      lit();
      store.getState().moveToken('monster', 500, 100);
      await vi.waitFor(() => expect(tokenGroup('monster').x).toBe(500));
      expect(ticker.size).toBe(0);
    });

    it('glides a party token, which the players see wherever it stands', async () => {
      store.getState().addTokens([token({ id: 'hero', vision: { enabled: true } })]);
      await waitForTokens('hero');
      lit();
      store.getState().moveToken('hero', 500, 100);
      await vi.waitFor(() => expect(ticker.size).toBe(1));
      ticker.advance(16);
      expect(tokenGroup('hero').x).toBeLessThan(500);
      ticker.advance(1000);
      expect(tokenGroup('hero').x).toBe(500);
    });

    it('still glides a dropped token from the pointer to its cell', async () => {
      store.getState().addTokens([token({ id: 'monster', x: 105, y: 105 })]);
      await waitForTokens('monster');
      lit();
      viewport.emit('pointerdown', pointerEvent(105, 105));
      viewport.emit('pointermove', pointerEvent(180, 105));
      viewport.emit('pointerup', pointerEvent(180, 105));
      expect(tokenGroup('monster').x).toBe(180);
      ticker.advance(1000);
      expect(tokenGroup('monster').x).toBe(175);
    });
  });

  describe('Selection & Drag', () => {
    it('should drag a token without selecting it and commit the snapped position as one undo step', async () => {
      store.getState().addTokens([token({ id: 'token-1', x: 105, y: 105 })]);
      await waitForTokens('token-1');
      expect(tokenRenderer.hitTestTokens(105, 105)).toBe('token-1');
      expect(tokenRenderer.hitTestTokens(900, 900)).toBeNull();
      const undoStepsBefore = getHistoryStore(store)!.getState().pastStates.length;

      viewport.emit('pointerdown', pointerEvent(105, 105));
      expect(store.getState().selectedIds).toEqual([]);

      viewport.emit('pointermove', pointerEvent(180, 105));
      expect(tokenGroup('token-1').position).toMatchObject({ x: 180, y: 105 });
      expect(store.getState().isDragging).toBe(true);

      viewport.emit('pointerup', pointerEvent(180, 105));
      expect(store.getState().selectedIds).toEqual([]);

      // 180 lies in the third 70px cell, whose centre is 175.
      expect(store.getState().objects.tokens['token-1']).toMatchObject({ x: 175, y: 105 });
      // The sprite glides from the pointer to the cell's centre.
      expect(tokenGroup('token-1').position).toMatchObject({ x: 180, y: 105 });
      ticker.advance(1000);
      expect(tokenGroup('token-1').position).toMatchObject({ x: 175, y: 105 });
      expect(store.getState().isDragging).toBe(false);
      expect(selectionOverlayUpdater).toHaveBeenCalled();
      expect(getHistoryStore(store)!.getState().pastStates).toHaveLength(undoStepsBefore + 1);
    });

    it('should select a clicked token on release, and drag a token from outside the selection without what is selected', async () => {
      store.getState().addTokens([token({ id: 'token-1', x: 105, y: 105 })]);
      store.getState().addTokens([token({ id: 'token-2', x: 315, y: 105 })]);
      await waitForTokens('token-1', 'token-2');
      const drawingDrag = vi.fn();
      pointer.attach('annotations', { gripDown: () => false, pointerDown: () => false, menuAt: () => false, openMenu: () => false, dragAlong: drawingDrag, cursorAt: () => null, leave: () => undefined });

      viewport.emit('pointerdown', pointerEvent(315, 105));
      expect(store.getState().selectedIds).toEqual([]);
      viewport.emit('pointerup', pointerEvent(315, 105));
      expect(store.getState().selectedIds).toEqual(['token-2']);
      expect(drawingDrag).not.toHaveBeenCalled();

      viewport.emit('pointerdown', pointerEvent(105, 105));
      viewport.emit('pointermove', pointerEvent(180, 105));
      viewport.emit('pointerup', pointerEvent(180, 105));
      expect(store.getState().selectedIds).toEqual(['token-2']);
      expect(drawingDrag).not.toHaveBeenCalled();

      // A selected token's press still takes the selected drawings and texts along
      viewport.emit('pointerdown', pointerEvent(315, 105));
      expect(drawingDrag).toHaveBeenCalledTimes(1);
      viewport.emit('pointerup', pointerEvent(315, 105));
    });
  });

  describe('Drawings and texts in the dispatch', () => {
    /** What the dispatch asked of the drawings and texts for one press, in order. */
    const asked: string[] = [];
    const answers = { grip: false, press: true, menu: true };
    const press = (x: number, y: number, button = 0): string[] => {
      asked.length = 0;
      viewport.emit('pointerdown', { ...pointerEvent(x, y), button } as FederatedPointerEvent);
      viewport.emit('pointerup', pointerEvent(x, y));
      return [...asked];
    };

    beforeEach(async () => {
      Object.assign(answers, { grip: false, press: true, menu: true });
      pointer.attach('annotations', {
        gripDown: () => { asked.push('grip'); return answers.grip; },
        pointerDown: () => { asked.push('press'); return answers.press; },
        menuAt: () => { asked.push('menu?'); return answers.menu; },
        openMenu: () => { asked.push('menu'); return true; },
        dragAlong: () => undefined, cursorAt: () => null, leave: () => undefined,
      });
      store.getState().addTokens([token({ id: 'token-1', x: 105, y: 105 })]);
      await waitForTokens('token-1');
    });

    it('asks for their handles before a token, and for themselves only after it', () => {
      store.getState().setActiveTool('move');
      // On the token: no handle there, so the token takes the press and no drawing is asked.
      expect(press(105, 105)).toEqual(['grip']);
      expect(press(600, 600)).toEqual(['grip', 'press']);
      // A handle that stands over the token takes the press from it.
      answers.grip = true;
      store.getState().clearSelection();
      expect(press(105, 105)).toEqual(['grip']);
      expect(store.getState().selectedIds).toEqual([]);
    });

    it('lets the Draw tool give them every press, over a token too, and no other tool any', () => {
      store.getState().setActiveTool('draw');
      expect(press(105, 105)).toEqual(['grip', 'press']);
      expect(store.getState().selectedIds).toEqual([]);
      for (const tool of ['measure', 'fog', 'note-pin'] as const) {
        store.getState().setActiveTool(tool);
        expect(press(600, 600), tool).toEqual(['grip']);
      }
    });

    it('opens their menu when a right press is released in place, but not over a token, whose menu it is', () => {
      store.getState().setActiveTool('move');
      expect(press(600, 600, 2)).toEqual(['menu?', 'menu']);
      expect(press(105, 105, 2)).toEqual([]);
      store.getState().setActiveTool('draw');
      expect(press(105, 105, 2)).toEqual(['menu?', 'menu']);
      // Nothing of theirs there: nothing is opened, and whatever lies under them is asked next.
      answers.menu = false;
      expect(press(600, 600, 2)).toEqual(['menu?']);
    });

    it('asks them for the cursor of every move with the Draw tool, with Alt as it is held, and shows what they answer', () => {
      const asked: boolean[] = [];
      let answer: string | null = 'none';
      pointer.attach('annotations', {
        gripDown: () => false, pointerDown: () => false, menuAt: () => false, openMenu: () => false, dragAlong: () => undefined, leave: () => undefined,
        cursorAt: (_x, _y, _covered, free) => { asked.push(free === true); return answer; },
      });
      store.getState().setActiveTool('draw');
      // What a press will place is the cursor: the system's is hidden, over a token too.
      viewport.emit('pointermove', pointerEvent(105, 105));
      expect(viewport.cursor).toBe('none');
      viewport.emit('pointermove', { ...pointerEvent(600, 600), altKey: true } as FederatedPointerEvent);
      expect(asked).toEqual([false, true]);
      // Nothing to place, nothing to take: the system's cursor is back.
      answer = null;
      viewport.emit('pointermove', pointerEvent(600, 600));
      expect(viewport.cursor).toBe('default');
    });

    it('leaves a right press on them unhandled, so a right-drag that starts on a fill pans and opens nothing', () => {
      store.getState().setActiveTool('move');
      asked.length = 0;
      const down = { ...pointerEvent(600, 600), button: 2 } as FederatedPointerEvent;
      viewport.emit('pointerdown', down);
      expect(isHandled(down)).toBe(false);
      expect(asked).toEqual(['menu?']);
      // Past the viewport's own threshold the press is a pan.
      viewport.emit('pointermove', { ...pointerEvent(600 + viewport.threshold + 20, 600), button: 2 } as FederatedPointerEvent);
      viewport.emit('pointerup', { ...pointerEvent(600 + viewport.threshold + 20, 600), button: 2 } as FederatedPointerEvent);
      expect(asked).toEqual(['menu?']);
      expect(store.getState().selectedIds).toEqual([]);
    });
  });

  describe('Light markers in the dispatch', () => {
    const lightHandlers = (takes: boolean): { pointerDown: ReturnType<typeof vi.fn>; cursorAt: ReturnType<typeof vi.fn>; leave: ReturnType<typeof vi.fn> } => ({
      pointerDown: vi.fn(() => takes),
      cursorAt: vi.fn(() => (takes ? 'pointer' : null)),
      leave: vi.fn(),
    });

    it('gives a left press to a light marker before the token beneath it, with the select tool', async () => {
      store.getState().addTokens([token({ id: 'token-1', x: 105, y: 105 })]);
      await waitForTokens('token-1');
      const lights = lightHandlers(true);
      pointer.attach('lights', lights);

      viewport.emit('pointerdown', pointerEvent(105, 105));
      viewport.emit('pointerup', pointerEvent(105, 105));

      expect(lights.pointerDown).toHaveBeenCalledWith(105, 105, expect.anything());
      expect(store.getState().selectedIds).toEqual([]);
    });

    it('lets the press through to the token where no marker takes it', async () => {
      store.getState().addTokens([token({ id: 'token-1', x: 105, y: 105 })]);
      await waitForTokens('token-1');
      pointer.attach('lights', lightHandlers(false));

      viewport.emit('pointerdown', pointerEvent(105, 105));
      viewport.emit('pointerup', pointerEvent(105, 105));

      expect(store.getState().selectedIds).toEqual(['token-1']);
    });

    it('asks pins and door badges first', () => {
      const lights = lightHandlers(true);
      pointer.attach('lights', lights);
      const pinClick = vi.fn();
      pointer.attach('pins', { hitTest: (x) => (x < 50 ? 'pin-1' : null), press: pinClick, hover: () => undefined });
      pointer.attach('doors', doorBadges((x) => x > 500));

      viewport.emit('pointerdown', pointerEvent(20, 20));
      viewport.emit('pointerdown', pointerEvent(600, 20));
      expect(pinClick).toHaveBeenCalledTimes(1);
      expect(lights.pointerDown).not.toHaveBeenCalled();

      viewport.emit('pointerdown', pointerEvent(300, 20));
      expect(lights.pointerDown).toHaveBeenCalledTimes(1);
    });

    it('leaves a right press to the menus', () => {
      const lights = lightHandlers(true);
      pointer.attach('lights', lights);
      viewport.emit('pointerdown', { ...pointerEvent(300, 20), button: 2 } as unknown as FederatedPointerEvent);
      expect(lights.pointerDown).not.toHaveBeenCalled();
    });

    it('shows the marker\'s cursor on hover and clears the hover when the pointer leaves the canvas', () => {
      const lights = lightHandlers(true);
      pointer.attach('lights', lights);
      viewport.emit('pointermove', { ...pointerEvent(300, 20), clientX: 300, clientY: 20 });
      expect(lights.cursorAt).toHaveBeenCalledWith(300, 20);
      expect(viewport.cursor).toBe('pointer');
      canvas.dispatchEvent(new Event('pointerleave'));
      expect(lights.leave).toHaveBeenCalled();
    });
  });

  // A marker takes its click with any tool; the tool must not also draw, measure or place there.
  describe('A click on a marker and the active tool', () => {
    const MARKERS: [string, number][] = [['a note pin', 20], ['a door badge', 530], ['a light marker', 300]];
    const OFF_MARKERS = 700;

    beforeEach(() => {
      pointer.attach('pins', { hitTest: (x) => (x < 50 ? 'pin-1' : null), press: vi.fn(), hover: () => undefined });
      pointer.attach('doors', doorBadges((x) => x > 500 && x < 560));
      pointer.attach('lights', { pointerDown: (x) => x > 290 && x < 310, cursorAt: () => null, leave: () => undefined });
    });

    const click = (x: number): void => {
      viewport.emit('pointerdown', pointerEvent(x, 200));
      viewport.emit('pointerup', pointerEvent(x, 200));
      viewport.emit('pointertap', pointerEvent(x, 200));
    };

    it.each(MARKERS)('draws no stroke and stamps no icon on %s', (_marker, x) => {
      const drawing = new AnnotationsRenderer({ viewport, store, grid: () => null, audience: view.audience });
      try {
        store.getState().setActiveTool('draw');
        for (const mode of ['pen', 'stamp'] as const) {
          store.getState().setDrawTool({ mode });
          click(x);
        }
        expect(store.getState().objects.drawings).toEqual({});
        click(OFF_MARKERS);
        expect(Object.keys(store.getState().objects.drawings)).toHaveLength(1);
      } finally {
        drawing.destroy();
      }
    });

    it.each(MARKERS)('starts no measurement on %s', (_marker, x) => {
      const measure = new MeasureRenderer(viewport, store, gridSystem);
      const started = (): boolean => measure.measurements.get().live !== null;
      try {
        store.getState().setActiveTool('measure');
        viewport.emit('pointerdown', pointerEvent(x, 200));
        expect(started()).toBe(false);
        viewport.emit('pointerup', pointerEvent(x, 200));
        viewport.emit('pointerdown', pointerEvent(OFF_MARKERS, 200));
        expect(started()).toBe(true);
      } finally {
        measure.destroy();
      }
    });

    it.each(MARKERS)('paints no fog on %s', (_marker, x) => {
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(new Proxy({}, { get: () => (): void => undefined }) as never);
      const fog = new FogOfWarRenderer(viewport, { canvas: createEl('canvas') } as unknown as Application, eventBus as never, store, () => null, view.audience);
      try {
        store.getState().setActiveTool('fog');
        click(x);
        expect(store.getState().objects.fog).toEqual({});
        click(OFF_MARKERS);
        expect(Object.keys(store.getState().objects.fog)).toHaveLength(1);
      } finally {
        fog.destroy();
        vi.restoreAllMocks();
      }
    });

    it.each(MARKERS)('starts no text on %s', (_marker, x) => {
      // The field a text is typed in lies over the canvas, in what holds it.
      const host = document.body.appendChild(document.createElement('div'));
      host.append(viewport.options.events.domElement);
      const drawing = new AnnotationsRenderer({ viewport, store, grid: () => null, audience: view.audience });
      try {
        store.getState().setDrawTool({ mode: 'text' });
        store.getState().setActiveTool('draw');
        click(x);
        expect(host.querySelector('textarea')).toBeNull();
        click(OFF_MARKERS);
        expect(host.querySelector('textarea')).not.toBeNull();
      } finally {
        drawing.destroy();
        host.remove();
      }
    });

    it.each(MARKERS)('places no note pin on %s', (_marker, x) => {
      const pins = new PinRenderer(viewport, eventBus, store, view.audience);
      const placed = vi.fn();
      eventBus.on('canvas-click', placed);
      try {
        store.getState().setActiveTool('note-pin');
        click(x);
        expect(placed).not.toHaveBeenCalled();
        click(OFF_MARKERS);
        expect(placed).toHaveBeenCalledTimes(1);
      } finally {
        pins.destroy();
      }
    });
  });

  // Fog is changed with the fog tool only: with any other tool a press goes to what lies under it.
  describe('Fog under the select and move tools', () => {
    let fog: FogOfWarRenderer;

    beforeEach(() => {
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(new Proxy({}, { get: () => (): void => undefined }) as never);
      fog = new FogOfWarRenderer(viewport, { canvas: createEl('canvas') } as unknown as Application, eventBus as never, store, () => null, view.audience);
      viewport.addChild(fog.getContainer());
      store.setState((state) => ({ objects: { ...state.objects, fog: { paint: fogRectangle({ x: 0, y: 0, width: 2000, height: 2000 }) } } }));
      openContextMenuGlobal.mockClear();
    });

    afterEach(() => {
      fog.destroy();
      vi.restoreAllMocks();
    });

    it.each(['select', 'move'] as const)('gives a press on fog to the token under it with the %s tool', async (tool) => {
      store.getState().setActiveTool(tool);
      store.getState().addTokens([token({ id: 'token-1', x: 105, y: 105 })]);
      await waitForTokens('token-1');
      expect(fog.getCommittedCoverage()?.covers({ x: 105, y: 105 })).toBe(true);
      const fogBefore = store.getState().objects.fog;

      viewport.emit('pointerdown', pointerEvent(105, 105));
      viewport.emit('pointerup', pointerEvent(105, 105));
      expect(store.getState().selectedIds).toEqual(['token-1']);

      viewport.emit('pointerdown', pointerEvent(105, 105));
      viewport.emit('pointermove', pointerEvent(180, 105));
      viewport.emit('pointerup', pointerEvent(180, 105));
      expect(store.getState().objects.tokens['token-1']).toMatchObject({ x: 175, y: 105 });
      expect(store.getState().selectedIds).toEqual(['token-1']);
      expect(store.getState().objects.fog).toBe(fogBefore);
    });

    it.each(['select', 'move'] as const)('leaves a press on fog over the empty map to the marquee and the pan with the %s tool: no fog is selected, moved or deleted', (tool) => {
      store.getState().setActiveTool(tool);
      const fogBefore = store.getState().objects.fog;

      const press = pointerEvent(900, 900);
      viewport.emit('pointerdown', press);
      expect(isHandled(press)).toBe(false);
      viewport.emit('pointermove', pointerEvent(960, 940));
      viewport.emit('pointerup', pointerEvent(960, 940));
      expect(store.getState().selectedIds).toEqual([]);

      const rightPress = { ...pointerEvent(900, 900), button: 2 } as unknown as FederatedPointerEvent;
      viewport.emit('pointerdown', rightPress);
      viewport.emit('pointerup', rightPress);
      expect(openContextMenuGlobal).not.toHaveBeenCalled();
      expect(store.getState().objects.fog).toBe(fogBefore);
    });
  });

  describe('Right-click', () => {
    const rightClick = (x: number, y: number): FederatedPointerEvent =>
      ({ ...pointerEvent(x, y), button: 2, clientX: x + 300, clientY: y + 40 }) as unknown as FederatedPointerEvent;

    it('opens the token menu at the pointer for a token inside fog, and no menu on the fog beside it', async () => {
      store.setState((state) => ({ objects: { ...state.objects, fog: { paint: fogRectangle({ x: 0, y: 0, width: 2000, height: 2000 }) } } }));
      store.getState().addTokens([token({ id: 'token-1', x: 105, y: 105 })]);
      await waitForTokens('token-1');
      openContextMenuGlobal.mockClear();

      viewport.emit('pointerdown', rightClick(105, 105));
      expect(openContextMenuGlobal).toHaveBeenCalledExactlyOnceWith(expect.any(Array), { x: 405, y: 145 });

      viewport.emit('pointerdown', rightClick(900, 900));
      viewport.emit('pointerup', rightClick(900, 900));
      expect(openContextMenuGlobal).toHaveBeenCalledTimes(1);
    });

    it('leaves a right press with the wall tool to the pan and opens the wall menu only when it is released in place', () => {
      const wallMenu = vi.fn();
      pointer.attach('walls', wallTool({ openMenu: wallMenu }));
      store.setState({ activeTool: 'wall' }); // the tool is behind a feature flag

      viewport.emit('pointerdown', rightClick(900, 900));
      viewport.emit('pointermove', rightClick(960, 900));
      viewport.emit('pointerup', rightClick(960, 900));
      expect(wallMenu).not.toHaveBeenCalled();

      viewport.emit('pointerdown', rightClick(900, 900));
      expect(wallMenu).not.toHaveBeenCalled();
      viewport.emit('pointerup', rightClick(902, 900));
      expect(wallMenu).toHaveBeenCalledExactlyOnceWith(900, 900, 1202, 940);
    });
  });

  describe('Hover', () => {
    it('should drop the statblock hover when the pointer leaves the canvas', async () => {
      store.getState().addTokens([token({ id: 'token-1', x: 105, y: 105, kind: 'character', statblockPath: 'Goblin.md' })]);
      await waitForTokens('token-1');
      const hovered = vi.fn();
      const left = vi.fn();
      eventBus.on('pin-hover-preview', hovered);
      eventBus.on('pin-hide-preview', left);

      viewport.emit('pointermove', { ...pointerEvent(105, 105), clientX: 105, clientY: 105 });
      expect(hovered).toHaveBeenCalledTimes(1);

      canvas.dispatchEvent(new Event('pointerleave'));
      expect(left).toHaveBeenCalledWith({ pin: expect.objectContaining({ id: 'token-1' }) });
    });

    it.each(['measure', 'fog', 'eraser', 'draw', 'wall', 'audio', 'stairs', 'asset', 'note-pin', 'laser-pointer'] as const)('should offer the statblock hover with the %s tool, whose own pointer takes the move', async (tool) => {
      store.getState().addTokens([token({ id: 'token-1', x: 105, y: 105, kind: 'character', statblockPath: 'Goblin.md' })]);
      await waitForTokens('token-1');
      store.setState({ activeTool: tool });
      // Each tool takes the move with a cursor of its own, as it does on the map
      pointer.attach('walls', wallTool());
      pointer.attach('sounds', { pointerDown: () => false });
      pointer.attach('stairs', { pointerDown: () => true, pointerMove: () => undefined, pointerUp: () => undefined, doubleClick: () => undefined, cursorAt: () => 'crosshair', busy: () => false });
      pointer.attach('annotations', { gripDown: () => false, pointerDown: () => false, menuAt: () => false, openMenu: () => false, dragAlong: () => undefined, cursorAt: () => (tool === 'draw' ? 'crosshair' : null), leave: () => undefined });
      // The fog tool's own brush, ring and guide listen to the same moves
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(new Proxy({}, { get: () => (): void => undefined }) as never);
      const fog = new FogOfWarRenderer(viewport, { canvas: createEl('canvas') } as unknown as Application, eventBus as never, store, () => null, view.audience);
      onTestFinished(() => {
        fog.destroy();
        vi.restoreAllMocks();
      });
      const hovered = vi.fn();
      const left = vi.fn();
      eventBus.on('pin-hover-preview', hovered);
      eventBus.on('pin-hide-preview', left);

      viewport.emit('pointermove', { ...pointerEvent(105, 105), clientX: 105, clientY: 105 });
      expect(hovered).toHaveBeenCalledWith(expect.objectContaining({ pin: expect.objectContaining({ id: 'token-1', notePath: 'Goblin.md' }) }));

      viewport.emit('pointermove', { ...pointerEvent(600, 600), clientX: 600, clientY: 600 });
      expect(left).toHaveBeenCalledWith({ pin: expect.objectContaining({ id: 'token-1' }) });
    });

    it('should drop the statblock hover of a token that went to another level', async () => {
      store.setState({
        levels: [
          { id: 'ground', name: 'Ground', elevation: { bottom: 0, top: 10 }, background: null },
          { id: 'upper', name: 'Upper', elevation: { bottom: 10, top: 20 }, background: null },
        ],
        viewedLevel: 'ground',
      });
      store.getState().addTokens([token({ id: 'token-1', x: 105, y: 105, kind: 'character', statblockPath: 'Goblin.md' })]);
      await waitForTokens('token-1');
      const left = vi.fn();
      eventBus.on('pin-hide-preview', left);

      viewport.emit('pointermove', { ...pointerEvent(105, 105), clientX: 105, clientY: 105 });
      store.getState().moveTokensToLevel(['token-1'], 'upper');
      viewport.emit('pointermove', { ...pointerEvent(600, 600), clientX: 600, clientY: 600 });

      expect(left).toHaveBeenCalledWith({ pin: expect.objectContaining({ id: 'token-1', notePath: 'Goblin.md' }) });
    });
  });

  describe('Canvas Listeners', () => {
    it('should forward a double-click to the wall tool', () => {
      const doubleClicked = vi.fn();
      pointer.attach('walls', wallTool({ doubleClick: doubleClicked }));
      store.setState({ activeTool: 'wall' }); // the tool is behind a feature flag

      canvas.dispatchEvent(new MouseEvent('dblclick'));
      expect(doubleClicked).toHaveBeenCalledTimes(1);
    });
  });

  describe('Token Visibility', () => {
    it('should show hidden tokens dimmed to the GM', async () => {
      store.getState().addTokens([token({ id: 'token-1', isHidden: true })]);
      await waitForTokens('token-1');

      expect(tokenGroup('token-1').visible).toBe(true);
      expect(tokenGroup('token-1').alpha).toBe(0.5);
    });

    it('should show tokens when isHidden is false', async () => {
      store.getState().addTokens([token({ id: 'token-1', isHidden: false })]);
      await waitForTokens('token-1');

      expect(tokenGroup('token-1').visible).toBe(true);
      expect(tokenGroup('token-1').alpha).toBe(1);
    });

    // The player window mirrors this canvas, so the DM previewing the player
    // perspective must see exactly what players get.
    describe('player perspective', () => {
      it('should hide hidden tokens added while the DM previews the player perspective', async () => {
        store.getState().setGMView(false);
        store.getState().addTokens([token({ id: 'token-1', isHidden: true })]);
        await waitForTokens('token-1');

        expect(tokenGroup('token-1').visible).toBe(false);
      });

      it('should hide already rendered hidden tokens when the DM switches to the player perspective', async () => {
        store.getState().addTokens([token({ id: 'token-1', isHidden: true })]);
        await waitForTokens('token-1');

        store.getState().setGMView(false);

        await vi.waitFor(() => expect(tokenGroup('token-1').visible).toBe(false));
      });

      it('should keep regular tokens with vault images visible in the player perspective', async () => {
        store.getState().setGMView(false);
        store.getState().addTokens([token({ id: 'token-1', isHidden: false })]);
        await waitForTokens('token-1');

        expect(tokenGroup('token-1').visible).toBe(true);
      });

      // With dynamic lighting the canvas hides what the players' tokens do not see, as their frame does.
      describe('with the players\' sight', () => {
        const tokenUi = (id: string): Container =>
          (tokenRenderer as unknown as { uiManager: { getTokenUIs(): Record<string, { getContainer(): Container }> } })
            .uiManager.getTokenUIs()[id]!.getContainer();

        it('should hide a token the players do not see, with its nameplate and bars', async () => {
          tokenRenderer.setPlayerSightProvider(() => (id) => (id !== 'token-1' ? 'seen' : 'unseen'));
          store.getState().addTokens([token({ id: 'token-1', kind: 'character', statblockPath: 'Goblin.md', name: 'Goblin', showNameplate: true })]);
          store.getState().addTokens([token({ id: 'token-2', x: 300, kind: 'character', statblockPath: 'Goblin.md', name: 'Orc', showNameplate: true })]);
          await waitForTokens('token-1', 'token-2');

          expect(tokenGroup('token-1').visible).toBe(false);
          expect(tokenUi('token-1').visible).toBe(false);
          expect(tokenGroup('token-2').visible).toBe(true);
          expect(tokenUi('token-2').visible).toBe(true);
          expect(tokenRenderer.hitTestTokens(100, 100)).toBeNull();
        });

        it('should show the token once the players see it, and hide it again when they lose it', async () => {
          let seen = false;
          tokenRenderer.setPlayerSightProvider(() => () => (seen ? 'seen' : 'unseen'));
          store.getState().addTokens([token({ id: 'token-1', kind: 'character', statblockPath: 'Goblin.md', name: 'Goblin', showNameplate: true })]);
          await waitForTokens('token-1');
          expect(tokenGroup('token-1').visible).toBe(false);

          seen = true;
          view.audience.refresh();
          expect(tokenGroup('token-1').visible).toBe(true);
          expect(tokenGroup('token-1').alpha).toBe(1);
          expect(tokenUi('token-1').visible).toBe(true);

          seen = false;
          view.audience.refresh();
          expect(tokenGroup('token-1').visible).toBe(false);
          expect(tokenUi('token-1').visible).toBe(false);
        });

        it('should keep the nameplate and bars of an unseen token hidden when the token changes', async () => {
          tokenRenderer.setPlayerSightProvider(() => (id) => (id !== 'token-1' ? 'seen' : 'unseen'));
          store.getState().addTokens([token({ id: 'token-1', kind: 'character', statblockPath: 'Goblin.md', name: 'Goblin', showNameplate: true })]);
          await waitForTokens('token-1');
          expect(tokenUi('token-1').visible).toBe(false);

          store.getState().updateToken('token-1', { name: 'Goblin boss', conditions: ['prone'] });
          await new Promise((resolve) => setTimeout(resolve, 20));

          expect(tokenGroup('token-1').visible).toBe(false);
          expect(tokenUi('token-1').visible).toBe(false);
        });

        it('should show a seen token\'s nameplate again after it changed while unseen', async () => {
          let seen = false;
          tokenRenderer.setPlayerSightProvider(() => () => (seen ? 'seen' : 'unseen'));
          store.getState().addTokens([token({ id: 'token-1', kind: 'character', statblockPath: 'Goblin.md', name: 'Goblin', showNameplate: true })]);
          await waitForTokens('token-1');
          store.getState().updateToken('token-1', { name: 'Goblin boss' });
          await new Promise((resolve) => setTimeout(resolve, 20));

          seen = true;
          view.audience.refresh();
          expect(tokenUi('token-1').visible).toBe(true);
        });

        it('should drop a token from the selection when the players lose sight of it', async () => {
          let seen = true;
          tokenRenderer.setPlayerSightProvider(() => () => (seen ? 'seen' : 'unseen'));
          store.getState().addTokens([token({ id: 'token-1' })]);
          store.getState().addTokens([token({ id: 'token-2', x: 300, isHidden: false })]);
          await waitForTokens('token-1', 'token-2');
          store.getState().setSelection(['token-1', 'token-2']);

          seen = false;
          tokenRenderer.setPlayerSightProvider(() => (id) => (id === 'token-2' ? 'seen' : 'unseen'));
          view.audience.refresh();

          expect(store.getState().selectedIds).toEqual(['token-2']);
        });

        it('should offer only the tokens the canvas shows for selecting all', async () => {
          tokenRenderer.setPlayerSightProvider(() => (id) => (id === 'token-2' ? 'seen' : 'unseen'));
          store.getState().addTokens([token({ id: 'token-1' })]);
          store.getState().addTokens([token({ id: 'token-2', x: 300 })]);
          await waitForTokens('token-1', 'token-2');

          expect(tokenRenderer.visibleTokenIds()).toEqual(['token-2']);
        });

        it('should keep a token that is being dragged visible until it is released, then follow sight', async () => {
          let seen = true;
          tokenRenderer.setPlayerSightProvider(() => () => (seen ? 'seen' : 'unseen'));
          store.getState().addTokens([token({ id: 'token-1', x: 105, y: 105 })]);
          await waitForTokens('token-1');

          viewport.emit('pointerdown', pointerEvent(105, 105));
          viewport.emit('pointermove', pointerEvent(180, 105));
          seen = false;
          view.audience.refresh();
          expect(tokenGroup('token-1').visible).toBe(true);

          viewport.emit('pointerup', pointerEvent(180, 105));
          expect(tokenGroup('token-1').visible).toBe(false);
          expect(store.getState().selectedIds).toEqual([]);
        });

        it('should give a picture of the scene the GM\'s tokens in session view, and be in session view afterwards', async () => {
          tokenRenderer.setPlayerSightProvider(() => (id) => (id !== 'token-1' ? 'seen' : 'unseen'));
          store.getState().setGMView(false);
          store.getState().addTokens([token({ id: 'token-1', kind: 'character', statblockPath: 'Goblin.md', name: 'Goblin', showNameplate: true })]);
          store.getState().addTokens([token({ id: 'token-2', x: 300, isHidden: true })]);
          store.getState().addTokens([token({ id: 'token-3', x: 500, kind: 'character', statblockPath: 'Goblin.md' })]);
          await waitForTokens('token-1', 'token-2', 'token-3');
          const look = (): unknown => ({
            unseen: { visible: tokenGroup('token-1').visible, alpha: tokenGroup('token-1').alpha, ui: tokenUi('token-1').visible },
            hidden: { visible: tokenGroup('token-2').visible, alpha: tokenGroup('token-2').alpha },
            seen: { visible: tokenGroup('token-3').visible, ui: tokenUi('token-3').visible },
          });
          const onCanvas = look();
          expect(onCanvas).toEqual({ unseen: { visible: false, alpha: 1, ui: false }, hidden: { visible: false, alpha: 1 }, seen: { visible: true, ui: false } });

          const picture = scenePicture({ tokens: tokensPicture(tokenRenderer) }, { x: 0, y: 0, resolution: 1 }, look);

          // The GM's picture: every token, the hidden one translucent, and only the token UI that has something to show.
          expect(picture).toEqual({ unseen: { visible: true, alpha: 1, ui: true }, hidden: { visible: true, alpha: 0.5 }, seen: { visible: true, ui: false } });
          expect(look()).toEqual(onCanvas);
          expect(tokenRenderer.visibleTokenIds()).toEqual(['token-3']);
        });

        describe('a token the players only sense', () => {
          const outlineLayer = (): Container => tokenRenderer.getSensedOutlineLayer() as Container;
          const heldOutlines = (): Container => outlineLayer().getChildByLabel('sensedOutlinesHeld')!;
          /** The layer with the outlines on it, without the group of the held ones. */
          const outlines = (): { children: Container[]; visible: boolean; zIndex: number } => {
            const layer = outlineLayer();
            return { children: layer.children.filter((child) => child !== heldOutlines()) as Container[], visible: layer.visible, zIndex: layer.zIndex };
          };
          const sensedSetup = async (): Promise<void> => {
            tokenRenderer.setPlayerSightProvider(() => (id) => (id === 'token-1' ? 'sensed' : id === 'token-2' ? 'unseen' : 'seen'));
            store.getState().addTokens([token({ id: 'token-1', kind: 'character', statblockPath: 'Goblin.md', name: 'Goblin', showNameplate: true })]);
            store.getState().addTokens([token({ id: 'token-2', x: 300 })]);
            store.getState().addTokens([token({ id: 'token-3', x: 500 })]);
            await waitForTokens('token-1', 'token-2', 'token-3');
            view.audience.refresh();
          };

          it('should show as an outline of its footprint, without art, nameplate or bars, and take no pointer', async () => {
            await sensedSetup();
            expect(tokenGroup('token-1').visible).toBe(false);
            expect(tokenUi('token-1').visible).toBe(false);
            expect(outlines().children).toHaveLength(1);
            expect(outlines().children[0]!.position).toMatchObject({ x: tokenGroup('token-1').x, y: tokenGroup('token-1').y });
            expect(tokenRenderer.hitTestTokens(100, 100)).toBeNull();
            expect(tokenRenderer.visibleTokenIds()).toEqual(['token-3']);
          });

          it('should keep its outline layer off until the players\' view switches it on', async () => {
            await sensedSetup();
            expect(outlines().visible).toBe(false);
            expect(outlines().zIndex).toBeGreaterThan(90);
            expect(outlines().zIndex).toBeLessThan(100);
          });

          it('should follow the players\' sight: seen it shows itself, unseen nothing', async () => {
            let perceived: 'seen' | 'sensed' | 'unseen' = 'sensed';
            tokenRenderer.setPlayerSightProvider(() => () => perceived);
            store.getState().addTokens([token({ id: 'token-1' })]);
            await waitForTokens('token-1');
            view.audience.refresh();
            expect(outlines().children).toHaveLength(1);

            perceived = 'seen';
            view.audience.refresh();
            expect(tokenGroup('token-1').visible).toBe(true);
            expect(outlines().children).toHaveLength(0);

            perceived = 'unseen';
            view.audience.refresh();
            expect(tokenGroup('token-1').visible).toBe(false);
            expect(outlines().children).toHaveLength(0);
          });

          it('should never outline a hidden token', async () => {
            tokenRenderer.setPlayerSightProvider(() => () => 'sensed');
            store.getState().addTokens([token({ id: 'token-1', isHidden: true })]);
            await waitForTokens('token-1');
            view.audience.refresh();
            expect(outlines().children).toHaveLength(0);
          });

          it('should draw no outline once the canvas shows the GM\'s view again', async () => {
            await sensedSetup();
            tokenRenderer.setPlayerSightProvider(() => undefined);
            view.audience.refresh();
            expect(outlines().children).toHaveLength(0);
            expect(tokenGroup('token-1').visible).toBe(true);
          });

          it('should outline it for the players\' frame and hide its art, nameplate and bars there', async () => {
            tokenRenderer.setPlayerSightProvider(() => undefined);
            store.getState().addTokens([token({ id: 'token-1', kind: 'character', statblockPath: 'Goblin.md', name: 'Goblin', showNameplate: true })]);
            store.getState().addTokens([token({ id: 'token-2', x: 300 })]);
            await waitForTokens('token-1', 'token-2');
            const layers = tokenRenderer.getPlayerViewLayers(
              { showTokenNameplates: true } as Parameters<typeof tokenRenderer.getPlayerViewLayers>[0],
              (id) => (id === 'token-1' ? 'sensed' : 'seen'),
            );
            expect(layers).toContainEqual({ layer: tokenGroup('token-1'), visible: false });
            expect(layers).not.toContainEqual({ layer: tokenGroup('token-2'), visible: false });
            expect(outlines().children).toHaveLength(1);
            const { playerHuds } = (tokenRenderer as unknown as { uiManager: { playerHuds: { of(id: string): { getContainer(): Container } | undefined } } }).uiManager;
            expect(playerHuds.of('token-1')!.getContainer().visible).toBe(false);
          });

          it('should keep the outline of a sensed token the pointer holds for the players\' frame: the canvas shows the token under the pointer', async () => {
            // The GM drags in GM view while the player window mirrors the canvas.
            tokenRenderer.setPlayerSightProvider(() => undefined);
            store.getState().addTokens([token({ id: 'token-1' })]);
            await waitForTokens('token-1');
            viewport.emit('pointerdown', pointerEvent(100, 100));
            const layers = tokenRenderer.getPlayerViewLayers(
              { showTokenNameplates: true } as Parameters<typeof tokenRenderer.getPlayerViewLayers>[0],
              () => 'sensed',
            );
            expect(tokenGroup('token-1').visible).toBe(true);
            expect(outlines().children).toHaveLength(0);
            expect(heldOutlines().children).toHaveLength(1);
            expect(heldOutlines().visible).toBe(false);
            expect(layers).toContainEqual({ layer: heldOutlines(), visible: true });
            expect(layers).toContainEqual({ layer: tokenGroup('token-1'), visible: false });
            viewport.emit('pointerup', pointerEvent(100, 100));
            tokenRenderer.getPlayerViewLayers({ showTokenNameplates: true } as Parameters<typeof tokenRenderer.getPlayerViewLayers>[0], () => 'sensed');
            expect(heldOutlines().children).toHaveLength(0);
            expect(outlines().children).toHaveLength(1);
          });

          it('should leave it out of a picture of the scene, which shows the token itself', async () => {
            await sensedSetup();
            outlineLayer().visible = true;
            const picture = scenePicture({ tokens: tokensPicture(tokenRenderer) }, { x: 0, y: 0, resolution: 1 }, () => ({
              outlines: outlineLayer().visible, token: tokenGroup('token-1').visible,
            }));
            expect(picture).toEqual({ outlines: false, token: true });
            expect(outlineLayer().visible).toBe(true);
            expect(tokenGroup('token-1').visible).toBe(false);
          });
        });

        it('should hide nothing by sight while the canvas shows the GM\'s view', async () => {
          tokenRenderer.setPlayerSightProvider(() => undefined);
          store.getState().addTokens([token({ id: 'token-1', isHidden: true })]);
          await waitForTokens('token-1');

          expect(tokenGroup('token-1').visible).toBe(true);
          expect(tokenGroup('token-1').alpha).toBe(0.5);
        });
      });
    });
  });

  // Measurements and other marks follow the tokens the players see: in their frame, and on the canvas while it shows their view.
  describe('What the players see of the tokens', () => {
    const paint = fogRectangle({ x: 150, y: 0, width: 100, height: 400 });
    const wireFog = (): void => tokenRenderer.setFogCoverageProvider(() => fogCoverage(store.getState().objects.fog));
    const setFog = (): void => store.setState((state) => ({ objects: { ...state.objects, fog: { paint } } }));

    it('answers for a players\' frame by its sight and committed fog, never for a hidden or missing token', async () => {
      wireFog();
      setFog();
      store.getState().addTokens([token({ id: 'seen' })]);
      store.getState().addTokens([token({ id: 'hidden', x: 300, isHidden: true })]);
      store.getState().addTokens([token({ id: 'covered', x: 200 })]);
      store.getState().addTokens([token({ id: 'dark', x: 400 })]);
      await waitForTokens('seen', 'hidden', 'covered', 'dark');
      const seen = tokenRenderer.playersSeeInFrame((id) => (id === 'dark' ? 'unseen' : 'seen'));
      expect(['seen', 'hidden', 'covered', 'dark', 'missing'].map(seen)).toEqual([true, false, false, false, false]);
      expect(['seen', 'dark'].map(tokenRenderer.playersSeeInFrame())).toEqual([true, true]);
    });

    it('answers for the canvas only while it shows the players\' view: session view or the peek', async () => {
      tokenRenderer.setPlayerSightProvider(() => (view.peeking() ? () => 'unseen' : undefined));
      store.getState().addTokens([token({ id: 'goblin' })]);
      await waitForTokens('goblin');
      expect(view.audience.seenOnCanvas()).toBeNull();
      store.getState().setGMView(false);
      expect(view.audience.seenOnCanvas()?.('goblin')).toBe(true);
      store.getState().setGMView(true);
      view.peek(true);
      expect(view.audience.seenOnCanvas()?.('goblin')).toBe(false);
    });

    it('draws the token UI as the players see it while the canvas shows their view: session view or the peek', async () => {
      tokenRenderer.setPlayerSightProvider(() => undefined);
      store.getState().addTokens([token({ id: 'goblin', kind: 'character' })]);
      await waitForTokens('goblin');
      const drawsForPlayers = (): boolean =>
        (tokenRenderer as unknown as { uiManager: { getTokenUIs(): Record<string, { playersView: boolean }> } }).uiManager.getTokenUIs().goblin!.playersView;
      expect(drawsForPlayers()).toBe(false);
      store.getState().setGMView(false);
      expect(drawsForPlayers()).toBe(true);
      store.getState().setGMView(true);
      expect(drawsForPlayers()).toBe(false);
      view.peek(true);
      expect(drawsForPlayers()).toBe(true);
      // A token placed meanwhile is drawn the same way
      store.getState().addTokens([token({ id: 'orc', kind: 'character', x: 300 })]);
      await waitForTokens('orc');
      expect((tokenRenderer as unknown as { uiManager: { getTokenUIs(): Record<string, { playersView: boolean }> } }).uiManager.getTokenUIs().orc!.playersView).toBe(true);
    });

    it('tells who follows what the players see of each token drawn once its art has loaded, in the GM\'s view too, and no more once stopped', async () => {
      const drawn = vi.fn();
      const stop = view.audience.onSightChange(drawn);
      store.getState().addTokens([token({ id: 'goblin' })]);
      expect(drawn).not.toHaveBeenCalled();
      await waitForTokens('goblin');
      expect(drawn).toHaveBeenCalledTimes(1);
      stop();
      store.getState().addTokens([token({ id: 'orc', x: 300 })]);
      await waitForTokens('orc');
      expect(drawn).toHaveBeenCalledTimes(1);
    });

    it('tells its listeners after every pass over the players\' sight and every change of the tokens', async () => {
      const listener = vi.fn();
      const stop = view.audience.onChange(listener);
      store.getState().addTokens([token({ id: 'goblin' })]);
      await waitForTokens('goblin');
      listener.mockClear();
      store.getState().setGMView(false);
      expect(listener).toHaveBeenCalled();
      listener.mockClear();
      store.getState().updateToken('goblin', { isHidden: true });
      expect(listener).toHaveBeenCalled();
      listener.mockClear();
      store.getState().removeObjects(['goblin']);
      expect(listener).toHaveBeenCalled();
      stop();
      listener.mockClear();
      store.getState().setGMView(true);
      expect(listener).not.toHaveBeenCalled();
    });

    it('tells them of a drag in session view only when the dragged token enters or leaves the players\' sight', async () => {
      wireFog();
      setFog();
      store.getState().setGMView(false);
      store.getState().addTokens([token({ id: 'moving', x: 105, y: 105 })]);
      await waitForTokens('moving');
      const listener = vi.fn();
      view.audience.onChange(listener);
      viewport.emit('pointerdown', pointerEvent(105, 105));
      viewport.emit('pointermove', pointerEvent(120, 105));
      const calls: number[] = [];
      for (const x of [130, 140, 180, 200, 220, 320, 330]) {
        listener.mockClear();
        viewport.emit('pointermove', pointerEvent(x, 105));
        calls.push(listener.mock.calls.length);
      }
      // Every move writes the store, which is one pass over the players' view; entering or leaving their sight tells them once more.
      expect(calls).toEqual([1, 1, 2, 1, 1, 2, 1]);
      viewport.emit('pointerup', pointerEvent(330, 105));
    });

    it('in the GM view, a drag asks nothing of the players\' sight or fog', async () => {
      const coverage = vi.fn(() => fogCoverage(store.getState().objects.fog));
      tokenRenderer.setFogCoverageProvider(coverage);
      setFog();
      tokenRenderer.setPlayerSightProvider(() => undefined);
      store.getState().addTokens([token({ id: 'moving', x: 105, y: 105 })]);
      await waitForTokens('moving');
      const listener = vi.fn();
      view.audience.onChange(listener);
      viewport.emit('pointerdown', pointerEvent(105, 105));
      coverage.mockClear();
      listener.mockClear();
      for (const x of [120, 180, 320]) viewport.emit('pointermove', pointerEvent(x, 105));
      expect(coverage).not.toHaveBeenCalled();
      expect(listener).not.toHaveBeenCalled();
      viewport.emit('pointerup', pointerEvent(320, 105));
    });
  });

  describe('Measurements in the players\' picture', () => {
    let measure: MeasureRenderer;
    let unwire: () => void;
    let perception: ((id: string) => 'seen' | 'unseen') | undefined;

    beforeEach(() => {
      perception = undefined;
      const active = (): boolean => view.peeking() || !store.getState().isGMView;
      tokenRenderer.setPlayerSightProvider(() => (active() ? perception : undefined));
      tokenRenderer.setFogCoverageProvider(() => fogCoverage(store.getState().objects.fog));
      measure = new MeasureRenderer(viewport, store, gridSystem);
      unwire = wirePlayerMeasurements({ measure, tokens: tokenRenderer, audience: view.audience, pointer, store, grid: gridSystem, lighting: () => perception });
    });

    afterEach(() => {
      unwire();
      measure.destroy();
    });

    /** The measurements' own parts among `layers`: the handles' layer, the areas' unlit outlines and the range marks are the GM's own. */
    const parts = (layers: LayerVisibility[]): LayerVisibility[] => layers.filter(({ layer }) => !measure.gmLayers.some((own) => own === layer));
    /** The measurement parts' `visible` on the canvas, the live ruler first. */
    const onCanvas = (): boolean[] => parts(measure.getGmViewLayers()).map(({ layer }) => layer.visible);
    /** What a players' frame shows of them. */
    const inFrame = (): boolean[] => parts(measure.getPlayerViewLayers(tokenRenderer.playersSeeInFrame(perception))).map(({ visible }) => visible);
    const keepRuler = (x: number): void => {
      store.getState().setMeasureTool({ keep: true });
      store.getState().setActiveTool('measure');
      viewport.emit('pointerdown', pointerEvent(x, 105));
      viewport.emit('pointermove', pointerEvent(x, 400));
      viewport.emit('pointerup', pointerEvent(x, 400));
    };

    it('leaves a ruler from a hidden token out of the frame and session view, and keeps it in a picture of the scene', async () => {
      store.getState().addTokens([token({ id: 'goblin', x: 105, y: 105, isHidden: true })]);
      await waitForTokens('goblin');
      store.getState().setActiveTool('measure');
      viewport.emit('pointerdown', pointerEvent(105, 105));
      viewport.emit('pointermove', pointerEvent(105, 400));
      expect(onCanvas()).toEqual([true, true]);
      expect(inFrame()).toEqual([false, false]);
      store.getState().setGMView(false);
      expect(onCanvas()).toEqual([false, false]);
      const picture = scenePicture({ tokens: tokensPicture(tokenRenderer), measures: { layersFor: () => measure.getGmViewLayers() } },
        {} as never, () => onCanvas());
      expect(picture).toEqual([true, true]);
      expect(onCanvas()).toEqual([false, false]);
      store.getState().setGMView(true);
      expect(onCanvas()).toEqual([true, true]);
    });

    it('hides a kept ruler during the peek while its token is out of the players\' sight', async () => {
      store.getState().addTokens([token({ id: 'goblin', x: 105, y: 105 })]);
      await waitForTokens('goblin');
      keepRuler(105);
      perception = () => 'unseen';
      expect(onCanvas()).toEqual([true, false, true, true]);
      view.peek(true);
      expect(onCanvas()).toEqual([true, false, false, false]);
      perception = () => 'seen';
      view.audience.refresh();
      expect(onCanvas()).toEqual([true, false, true, true]);
      view.peek(false);
    });

    it('hides a kept ruler in session view once its token is deleted, or the map reloads without it', async () => {
      store.getState().addTokens([token({ id: 'goblin', x: 105, y: 105 })]);
      store.getState().addTokens([token({ id: 'orc', x: 315, y: 105 })]);
      await waitForTokens('goblin', 'orc');
      keepRuler(105);
      keepRuler(315);
      store.getState().setGMView(false);
      expect(onCanvas()).toEqual([true, false, true, true, true, true]);
      store.getState().removeObjects(['goblin']);
      expect(onCanvas()).toEqual([true, false, false, false, true, true]);
      store.setState((state) => ({ mapPath: 'maps/other.atlasmap', objects: { ...state.objects, tokens: {} } }));
      eventBus.emit('map-loaded');
      expect(onCanvas()).toEqual([true, false, false, false, false, false]);
      expect(inFrame()).toEqual([true, false, false, false, false, false]);
      store.getState().setGMView(true);
      expect(onCanvas()).toEqual([true, false, true, true, true, true]);
    });

    it('puts the handle of a kept ruler that starts on a token on the token\'s rim: a press there is the handle\'s with any tool, the token\'s middle is the token\'s, and so is all of it in the players\' view', async () => {
      store.getState().addTokens([token({ id: 'goblin', x: 105, y: 105 })]);
      await waitForTokens('goblin');
      keepRuler(105);
      const [id] = Object.keys(store.getState().objects.measures ?? {});
      const click = (x: number, y: number): void => {
        viewport.emit('pointerdown', pointerEvent(x, y));
        viewport.emit('pointerup', pointerEvent(x, y));
      };
      // The badge stands on the rim of the goblin's space; pressed a little within it, the press is on the token and on the badge.
      const rim = auraBadgePoint({ x: 105, y: 105 }, { size: gridSize });
      const onBadge = { x: rim.x + (105 - rim.x) * 0.15, y: rim.y + (105 - rim.y) * 0.15 };
      // With the measure tool the handle's press measures nothing.
      click(onBadge.x, onBadge.y);
      expect(measure.measurements.get().live).toBeNull();
      expect(store.getState().measurePopover).toBe(id);
      store.getState().closeMeasurePopover();
      store.getState().setActiveTool('select');
      click(onBadge.x, onBadge.y);
      expect(store.getState().measurePopover).toBe(id);
      expect(store.getState().selectedIds).toEqual([]);
      // The token's middle, where the ruler starts, is the token's.
      store.getState().closeMeasurePopover();
      click(105, 105);
      expect(store.getState().measurePopover).toBeNull();
      expect(store.getState().selectedIds).toEqual(['goblin']);
      store.getState().clearSelection();
      // The players' view has no handles: the press on the badge's place is the token's.
      store.getState().setGMView(false);
      click(onBadge.x, onBadge.y);
      expect(store.getState().measurePopover).toBeNull();
      expect(store.getState().selectedIds).toEqual(['goblin']);
    });
  });

  describe('Instance badges in the players\' picture', () => {
    let perception: ((id: string) => 'seen' | 'sensed' | 'unseen') | undefined;

    beforeEach(() => {
      perception = undefined;
      const active = (): boolean => !store.getState().isGMView;
      tokenRenderer.setPlayerSightProvider(() => (active() ? perception : undefined));
      tokenRenderer.setFogCoverageProvider(() => fogCoverage(store.getState().objects.fog));
    });

    /** What a token's badge shows on the canvas now: nothing, or the GM's number. */
    const badgeLook = (id: string): string => {
      const group = tokenRenderer.getTokenSprites()[id];
      const badge = group?.getChildByLabel('instanceBadge');
      const text = badge?.getChildByLabel('badgeText');
      if (!group?.visible || !badge?.visible || !(text instanceof Text)) return 'none';
      return `gm ${text.text}`;
    };
    const looks = (...ids: string[]): string[] => ids.map(badgeLook);
    /** The same in a players' frame, composed as the player window's capture composes it. */
    const frameLooks = (...ids: string[]): string[] => {
      let result: string[] = [];
      captureWithLayerVisibility(tokenRenderer.getPlayerViewLayers(DEFAULT_SETTINGS.localPlayerView, perception), () => {}, () => { result = looks(...ids); });
      return result;
    };
    /** The same in a picture of the scene, always the GM's. */
    const pictureLooks = (...ids: string[]): string[] =>
      scenePicture({ tokens: tokensPicture(tokenRenderer) }, {} as never, () => looks(...ids));
    const goblins = async (...tokens: Array<Partial<TokenInput> & { id: string }>): Promise<void> => {
      for (const [index, entry] of tokens.entries()) store.getState().addTokens([token({ x: 105 + 140 * index, y: 105, ...entry })]);
      await waitForTokens(...tokens.map(({ id }) => id));
    };
    const hide = (id: string, isHidden: boolean): void => store.getState().updateToken(id, { isHidden });
    /** The numbers the players' initiative list takes from their last frame. */
    const listNumbers = (...ids: string[]): (number | null)[] => ids.map((id) => tokenRenderer.playerBadgeNumbers().numberOf(id));
    /** Checks the canvas once the change reached it, and then the players' frame. */
    const expectLooks = async (ids: string[], expected: string[]): Promise<void> => {
      await vi.waitFor(() => expect(looks(...ids)).toEqual(expected));
      expect(frameLooks(...ids)).toEqual(expected);
    };

    it('shows the players the GM\'s number on a token whose look-alike is hidden, and none on the hidden one', async () => {
      await goblins({ id: 'A' }, { id: 'B' });
      store.getState().setGMView(false);
      await expectLooks(['A', 'B'], ['gm 1', 'gm 2']);
      hide('B', true);
      await expectLooks(['A', 'B'], ['gm 1', 'none']);
      expect(listNumbers('A', 'B')).toEqual([1, null]);
      hide('B', false);
      await expectLooks(['A', 'B'], ['gm 1', 'gm 2']);
      store.getState().setGMView(true);
      expect(looks('A', 'B')).toEqual(['gm 1', 'gm 2']);
    });

    it('keeps the GM\'s numbers with their gaps on every screen, in one badge text', async () => {
      await goblins({ id: 'A' }, { id: 'B' }, { id: 'C' });
      store.getState().setGMView(false);
      hide('A', true);
      hide('B', true);
      await expectLooks(['A', 'B', 'C'], ['none', 'none', 'gm 3']);
      hide('B', false);
      await expectLooks(['A', 'B', 'C'], ['none', 'gm 2', 'gm 3']);
      // A picture of the scene taken in session view is the GM's.
      expect(pictureLooks('A', 'B', 'C')).toEqual(['gm 1', 'gm 2', 'gm 3']);
      store.getState().setGMView(true);
      expect(looks('A', 'B', 'C')).toEqual(['gm 1', 'gm 2', 'gm 3']);
      // The player window, while the GM view shows every token.
      expect(frameLooks('A', 'B', 'C')).toEqual(['none', 'gm 2', 'gm 3']);
      expect(listNumbers('A', 'B', 'C')).toEqual([null, 2, 3]);
      const badge = tokenRenderer.getTokenSprites().C?.getChildByLabel('instanceBadge');
      expect(badge?.children.map((child) => child.label)).toEqual(['badgeBg', 'badgeText']);
    });

    it('shows no badge on a token the players only sense, or that fog covers', async () => {
      await goblins({ id: 'A' }, { id: 'B' });
      store.getState().setGMView(false);
      perception = (id) => (id === 'B' ? 'sensed' : 'seen');
      view.audience.refresh();
      await expectLooks(['A', 'B'], ['gm 1', 'none']);
      perception = undefined;
      view.audience.refresh();
      await expectLooks(['A', 'B'], ['gm 1', 'gm 2']);
      store.setState((state) => ({ objects: { ...state.objects, fog: { paint: fogRectangle({ x: 200, y: 50, width: 100, height: 100 }) } } }));
      await expectLooks(['A', 'B'], ['gm 1', 'none']);
      expect(listNumbers('A', 'B')).toEqual([1, null]);
    });

    it('shows the players the number the GM\'s map gives a token whose art changed', async () => {
      await goblins({ id: 'g1' }, { id: 'g2' }, { id: 'o1', imagePath: ORC_IMAGE }, { id: 'o2', imagePath: ORC_IMAGE });
      store.getState().setGMView(false);
      await expectLooks(['g1', 'g2', 'o1', 'o2'], ['gm 1', 'gm 2', 'gm 1', 'gm 2']);
      store.getState().updateToken('g2', { imagePath: ORC_IMAGE });
      await expectLooks(['g1', 'g2', 'o1', 'o2'], ['none', 'gm 2', 'gm 1', 'gm 2']);
      store.getState().setGMView(true);
      expect(looks('g1', 'g2', 'o1', 'o2')).toEqual(['none', 'gm 2', 'gm 1', 'gm 2']);
    });

    it('frames the player window by its own sight while the command palette\'s player mode leaves the lighting off the canvas', async () => {
      await goblins({ id: 'A' }, { id: 'B' }, { id: 'C' });
      // B stands in the dark: the players' sight leaves it out, but the palette's player mode applies no lighting on the canvas.
      perception = (id) => (id === 'B' ? 'unseen' : 'seen');
      eventBus.emit('player-mode-changed', true);
      expect(looks('A', 'B', 'C')).toEqual(['gm 1', 'gm 2', 'gm 3']);
      expect(frameLooks('A', 'B', 'C')).toEqual(['gm 1', 'none', 'gm 3']);
      expect(looks('A', 'B', 'C')).toEqual(['gm 1', 'gm 2', 'gm 3']);
      eventBus.emit('player-mode-changed', false);
    });

    it('gives the players\' list no number while the lighting has no sight for the scene', async () => {
      await goblins({ id: 'A' }, { id: 'B' });
      let current = true;
      const active = (): boolean => !store.getState().isGMView;
      tokenRenderer.setPlayerSightProvider(() => (active() ? perception : undefined), () => current);
      frameLooks('A', 'B');
      expect(listNumbers('A', 'B')).toEqual([1, 2]);
      current = false;
      frameLooks('A', 'B');
      expect(listNumbers('A', 'B')).toEqual([null, null]);
    });

    it('does no players\' work in the GM view until a frame is captured', async () => {
      const shown = (tokenRenderer as unknown as { playerBadges: { pass(seen: (id: string) => boolean): void } }).playerBadges;
      const pass = vi.spyOn(shown, 'pass');
      await goblins({ id: 'A' }, { id: 'B' });
      hide('B', true);
      store.getState().moveToken('A', 175, 105);
      const settings = store.getState().tokenSettings;
      store.getState().setTokenSettings({ ...settings, showInstanceBadges: false });
      store.getState().setTokenSettings({ ...settings, showInstanceBadges: true });
      await vi.waitFor(() => expect(looks('A', 'B')).toEqual(['gm 1', 'gm 2']));
      expect(pass).not.toHaveBeenCalled();
      expect(frameLooks('A', 'B')).toEqual(['gm 1', 'none']);
      expect(pass).toHaveBeenCalledOnce();
    });
  });

  describe('Cleanup', () => {
    it('should properly clean up when destroyed', async () => {
      store.getState().addTokens([token({ id: 'token-1' })]);
      await waitForTokens('token-1');
      const group = tokenGroup('token-1');
      const container = tokenRenderer.getTokenContainer();

      // Presses reach the tokens through the map's pointer: the renderer listens to none itself
      expect(viewport.listenerCount('pointerdown')).toBe(viewportPointerDownListeners);

      destroyRenderer();

      expect(group.destroyed).toBe(true);
      expect(container.destroyed).toBe(true);
      expect(viewport.listenerCount('pointerdown')).toBe(viewportPointerDownListeners);

      // A destroyed renderer must not react to the store any more.
      store.getState().addTokens([token({ id: 'token-2' })]);
      expect(tokenRenderer.getTokenSprites()).toEqual({});
    });
  });
});
