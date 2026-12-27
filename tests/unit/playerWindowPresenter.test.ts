// @vitest-environment jsdom
import { EventEmitter } from '../../src/app/utils/typedEmitter';
import type { App } from 'obsidian';
import type { LocalPlayerView } from '../../src/app/local-player-view';
import { describe, expect, test, vi, beforeEach } from 'vitest';
import { Notice } from 'obsidian';
import { createStore } from 'zustand/vanilla';
import { subscribeWithSelector } from 'zustand/middleware';
import { createTabMetaStore } from '../../src/app/stores/tabMetaStore';
import { playerWindowStore, resetPlayerWindowStore } from '../../src/app/stores/playerWindowStore';
import { tableControlsStore } from '../../src/app/stores/tableControlsStore';
import { SettingsService } from '../../src/app/services/SettingsService';
import type { PlayerFrameSource } from '../../src/app/services/PlayerFrameMirror';
import { RenderScheduler } from '../../src/app/pixi/RenderScheduler';
import type { Application } from 'pixi.js';
import { fakeApp, fakeGroup } from '../mocks/schedulerApp';
import { FRAME } from '../mocks/playerFrameSource';

vi.mock('obsidian', async (importOriginal) => ({ ...await importOriginal<typeof import('obsidian')>(), Notice: vi.fn() }));

/** Whether Atlas runs in the desktop app; a test of Obsidian mobile switches it off. */
const platform = vi.hoisted(() => ({ desktop: true }));
vi.mock('../../src/app/platform/desktopOnly', () => ({
  isDesktopApp: () => platform.desktop,
  desktopOnly: <T,>(...items: T[]): T[] => (platform.desktop ? items : []),
}));

const serviceMock = vi.hoisted(() => ({
  isWindowOpen: vi.fn(() => false),
  openLeaf: vi.fn(async (): Promise<unknown> => null),
  openPlayerView: vi.fn((): unknown => null),
  presentCanvas: vi.fn(),
  holdCurrentFrame: vi.fn(),
  releaseHeldFrame: vi.fn(),
  attachToView: vi.fn(),
  freezeCamera: vi.fn(),
  getWindow: vi.fn(() => null),
  releaseSource: vi.fn(),
  awaitsSource: vi.fn(() => false),
  mirrors: vi.fn(() => false),
}));

vi.mock('../../src/app/services/PlayerWindowService', async () => {
  const { playerWindowStore: store } = await import('../../src/app/stores/playerWindowStore');
  class PlayerWindowService {
    static getInstance(): PlayerWindowService {
      return new PlayerWindowService();
    }
    static openLeaf = serviceMock.openLeaf;
    static openPlayerView = serviceMock.openPlayerView;
    isWindowOpen = serviceMock.isWindowOpen;
    attachToView = serviceMock.attachToView;
    freezeCamera = serviceMock.freezeCamera;
    getWindow = serviceMock.getWindow;
    isTrueScale = (): boolean => false;
    ownsView = () => false;
    holdCurrentFrame = serviceMock.holdCurrentFrame;
    releaseHeldFrame = serviceMock.releaseHeldFrame;
    releaseSource = serviceMock.releaseSource;
    awaitsSource = serviceMock.awaitsSource;
    mirrors = serviceMock.mirrors;
    presentCanvas(source: PlayerFrameSource, tabId: string): void {
      serviceMock.presentCanvas(source, tabId);
      store.setState({ shownTabId: tabId });
    }
  }
  return { PlayerWindowService };
});

import { followPresentedScene, openPlayerWindow, restorePlayerWindow, presentTab } from '../../src/app/services/PlayerWindowPresenter';
import { setPlatformSource } from '../../src/app/i18n';
import { presentedSceneOf, PRESENTED_SCENE_KEY } from '../../src/app/services/presentedScene';
import { presentLevelInsteadOf } from '../../src/app/services/presentedLevel';

import { AtlasView } from '../../src/app/atlas-view';
import { MapController } from '../../src/app/MapController';
import { NO_STRETCH } from '../../src/app/grid/mapStretch';
import { ATLAS_VIEW_TYPE } from '../../src/app/atlasViewType';

interface SceneState { isMapLoading: boolean; mapLoaded: boolean; mapPath: string | null }

interface FakeView {
  view: any;
  canvas: HTMLCanvasElement;
  withPlayerSafeFrame: ReturnType<typeof vi.fn>;
  playerRollTokens: ReturnType<typeof vi.fn>;
  atlasStore: ReturnType<typeof createStore<SceneState>>;
  canRenderPlayerFrame: ReturnType<typeof vi.fn>;
  releasePlayerFrame: ReturnType<typeof vi.fn>;
}

/** A view whose map canvas belongs to `app`, by default one that renders on every tick. */
function createFakeView(app?: Application): FakeView {
  const tabMetaStore = createTabMetaStore();
  const atlasStore = createStore<SceneState>(() => ({ isMapLoading: false, mapLoaded: true, mapPath: null }));
  const canvas = document.createElement('canvas');
  const withPlayerSafeFrame = vi.fn((capture: () => void) => capture());
  const playerRollTokens = vi.fn(() => new Map());
  const diceEvents = new EventEmitter();
  const canRenderPlayerFrame = vi.fn(() => true);
  const releasePlayerFrame = vi.fn();
  const renderer = { getAppInstance: () => (app ? Object.assign(app, { canvas }) : { canvas }), withPlayerSafeFrame, playerRollTokens, playerBadgeNumbers: () => null, canRenderPlayerFrame, releasePlayerFrame };
  const view = {
    getViewType: () => ATLAS_VIEW_TYPE,
    viewId: 'view-1',
    tabMetaStore,
    atlasStore,
    serviceManager: { getEventBus: () => diceEvents, getRendererService: () => ({ getRenderer: () => renderer, getViewport: () => undefined }) },
    switchToTab: vi.fn(async (tabId: string) => {
      tabMetaStore.getState().setActiveTab(tabId);
    }),
    register: vi.fn(),
  };
  return { view, canvas, withPlayerSafeFrame, playerRollTokens, atlasStore, canRenderPlayerFrame, releasePlayerFrame };
}

/** Matches the frame source the presenter builds for the view that owns `store`. */
const frameSourceFor = (store: unknown): PlayerFrameSource =>
  expect.objectContaining({ store, withPlayerSafeFrame: expect.any(Function) });

/** An app with the vault's local storage, where the presented scene is kept. */
function deviceApp(leaves: unknown[] = []): App & { stored: Map<string, unknown> } {
  const stored = new Map<string, unknown>();
  return {
    stored,
    loadLocalStorage: (key: string) => stored.get(key) ?? null,
    saveLocalStorage: (key: string, value: unknown) => void stored.set(key, value),
    workspace: { getLeavesOfType: () => leaves, revealLeaf: vi.fn(), getActiveViewOfType: () => null },
  } as unknown as App & { stored: Map<string, unknown> };
}

/** The frame source the open window was last given. */
const shownSource = (): PlayerFrameSource => serviceMock.presentCanvas.mock.calls.at(-1)![0];

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 10));

/**
 * The frame is released two animation frames after the load finishes, and Windows' 15.6ms timer
 * granularity makes that longer than any fixed wait worth writing. Waits for the call itself.
 * A check that nothing was released keeps `flush`: a poll cannot show that nothing happened.
 */
const waitForRelease = (store: unknown): Promise<void> =>
  vi.waitFor(() => expect(serviceMock.releaseHeldFrame).toHaveBeenCalledWith(frameSourceFor(store)));

describe('PlayerWindowPresenter', () => {
  let app: ReturnType<typeof deviceApp>;

  beforeEach(() => {
    app = deviceApp();
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(0), 0));
    resetPlayerWindowStore();
    serviceMock.isWindowOpen.mockReturnValue(true);
    Object.values(serviceMock).forEach((fn) => fn.mockClear());
  });

  test('switches to the tab, shows its canvas in the open window and makes it the presented scene', async () => {
    const { view, withPlayerSafeFrame } = createFakeView();
    const tavern = view.tabMetaStore.getState().addTab('maps/tavern.md', 'Tavern');
    const dungeon = view.tabMetaStore.getState().addTab('maps/dungeon.md', 'Dungeon');
    view.tabMetaStore.getState().setActiveTab(tavern);

    await presentTab(app, view, dungeon);

    expect(view.switchToTab).toHaveBeenCalledWith(dungeon);
    expect(serviceMock.presentCanvas).toHaveBeenCalledWith(frameSourceFor(view.atlasStore), dungeon);
    expect(presentedSceneOf(app).get()).toEqual({ tabId: dungeon, filePath: 'maps/dungeon.md' });
    expect(playerWindowStore.getState().shownTabId).toBe(dungeon);
    expect(vi.mocked(Notice)).toHaveBeenLastCalledWith('Player view shows Dungeon');

    // Frames are captured through the renderer so DM-only layers stay out of the player view.
    const source = shownSource();
    expect(source.diceEvents).toBe(view.serviceManager.getEventBus());
    const capture = vi.fn();
    const settings = new SettingsService({} as any).get('localPlayerView');
    source.withPlayerSafeFrame(capture, settings, FRAME);
    expect(withPlayerSafeFrame).toHaveBeenCalledWith(capture, settings, FRAME);
    expect(capture).toHaveBeenCalledTimes(1);
    expect(source.beforeRender).toBeUndefined();
  });

  test('lets the mirror ask whether the view can render, and give its frame back', async () => {
    const { view, canRenderPlayerFrame, releasePlayerFrame } = createFakeView();
    const tavern = view.tabMetaStore.getState().addTab('maps/tavern.md', 'Tavern');
    await presentTab(app, view, tavern);
    const source = shownSource();

    canRenderPlayerFrame.mockReturnValue(false);
    expect(source.canRender?.()).toBe(false);
    source.release?.();
    expect(releasePlayerFrame).toHaveBeenCalledTimes(1);
  });

  test('tells the mirror the screen of the DM and what it shows', async () => {
    const { view } = createFakeView({ renderer: { resolution: 1.25 } } as unknown as Application);
    const viewport = { screenWidth: 1200, screenHeight: 800, center: { x: 600, y: 400 }, scale: { x: 1 } };
    const rendererService = view.serviceManager.getRendererService();
    view.serviceManager.getRendererService = () => ({ ...rendererService, getViewport: () => viewport });
    const tavern = view.tabMetaStore.getState().addTab('maps/tavern.md', 'Tavern');

    await presentTab(app, view, tavern);

    const source = shownSource();
    expect(source.getScreen?.()).toEqual({ width: 1200, height: 800, resolution: 1.25 });
    // The DM's camera comes with the world rectangle the pane shows through it
    viewport.scale.x = 0.5;
    expect(source.getCamera?.()).toEqual({ centerX: 600, centerY: 400, scale: 0.5, width: 2400, height: 1600 });
    // Read anew for every frame: the pane may have changed size since
    viewport.screenWidth = 900;
    expect(source.getScreen?.()).toEqual({ width: 900, height: 800, resolution: 1.25 });
    expect(source.getCamera?.()).toMatchObject({ width: 1800, height: 1600 });
  });

  test('offers captures right before the renders of a canvas that renders on change', async () => {
    const { app, ticker } = fakeApp(fakeGroup());
    const scheduler = new RenderScheduler(app);
    ticker.update(16);
    const { view, withPlayerSafeFrame } = createFakeView(app);
    const tavern = view.tabMetaStore.getState().addTab('maps/tavern.md', 'Tavern');

    await presentTab(app, view, tavern);
    const source = shownSource();
    const beforeRender = source.beforeRender!;
    const listener = vi.fn();
    const stop = beforeRender.listen(listener);

    ticker.update(32);
    expect(listener).not.toHaveBeenCalled();
    beforeRender.requestRender();
    ticker.update(48);
    expect(listener).toHaveBeenCalledWith(48);

    const capture = vi.fn();
    const settings = new SettingsService({} as any).get('localPlayerView');
    beforeRender.withPlayerSafeFrame(capture, settings, FRAME);
    expect(withPlayerSafeFrame).toHaveBeenCalledWith(capture, settings, FRAME, true);

    stop();
    beforeRender.requestRender();
    ticker.update(64);
    expect(listener).toHaveBeenCalledTimes(1);
    scheduler.destroy();
  });

  test('binds the rendered source to its view and scene, which rolls are named from', async () => {
    const { view, atlasStore, playerRollTokens } = createFakeView();
    const dungeon = view.tabMetaStore.getState().addTab('maps/dungeon.md', 'Dungeon');
    atlasStore.setState({ mapPath: 'maps/dungeon.md' });

    await presentTab(app, view, dungeon);
    const source = shownSource();
    expect(source.rollSources).toMatchObject({ viewId: 'view-1', mapPath: 'maps/dungeon.md' });
    source.rollSources!.shownTokens(['wolf']);
    expect(playerRollTokens).toHaveBeenCalledWith('maps/dungeon.md', ['wolf']);

    // The scene is the one rendered: another loading into the same store does not take its place
    atlasStore.setState({ mapPath: 'maps/tavern.md' });
    source.rollSources!.shownTokens();
    expect(playerRollTokens).toHaveBeenLastCalledWith('maps/dungeon.md', undefined);
  });

  test('offers no answers about rolls for a canvas that shows no scene file', async () => {
    const { view } = createFakeView();
    const tavern = view.tabMetaStore.getState().addTab('maps/tavern.md', 'Tavern');
    await presentTab(app, view, tavern);
    const source = shownSource();
    expect(source.rollSources).toBeUndefined();
  });

  test('does not present a tab whose scene failed to load', async () => {
    const { view, atlasStore } = createFakeView();
    const tavern = view.tabMetaStore.getState().addTab('maps/tavern.md', 'Tavern');
    atlasStore.setState({ mapLoaded: false });

    await presentTab(app, view, tavern);

    expect(serviceMock.presentCanvas).not.toHaveBeenCalled();
    expect(presentedSceneOf(app).get()).toBeNull();
  });

  describe('returning to the presented tab', () => {
    const TAVERN = 'maps/tavern.md';
    const DUNGEON = 'maps/dungeon.md';

    /** Tavern is presented, then the DM opens Dungeon: players keep Tavern's last frame. */
    async function presentTavernThenBrowse(): Promise<FakeView & { tavern: string; dungeon: string }> {
      const fake = createFakeView();
      const tavern = fake.view.tabMetaStore.getState().addTab(TAVERN, 'Tavern');
      const dungeon = fake.view.tabMetaStore.getState().addTab(DUNGEON, 'Dungeon');
      fake.atlasStore.setState({ mapPath: TAVERN });
      serviceMock.isWindowOpen.mockReturnValue(true);
      await presentTab(app, fake.view, tavern);
      expect(serviceMock.presentCanvas).toHaveBeenCalledWith(frameSourceFor(fake.view.atlasStore), tavern);

      fake.view.tabMetaStore.getState().setActiveTab(dungeon);
      expect(serviceMock.holdCurrentFrame).toHaveBeenCalledTimes(1);
      fake.atlasStore.setState({ mapLoaded: false, isMapLoading: true, mapPath: DUNGEON });
      fake.atlasStore.setState({ mapLoaded: true, isMapLoading: false });
      return { ...fake, tavern, dungeon };
    }

    test('leaves a window that still shows the tab live on its frame source when the tab loads again', async () => {
      const fake = createFakeView();
      const tavern = fake.view.tabMetaStore.getState().addTab(TAVERN, 'Tavern');
      fake.atlasStore.setState({ mapPath: TAVERN });
      await presentTab(app, fake.view, tavern);
      serviceMock.mirrors.mockReturnValue(true);
      fake.atlasStore.setState({ isMapLoading: true });
      fake.atlasStore.setState({ isMapLoading: false });
      await flush();
      serviceMock.mirrors.mockReturnValue(false);
      expect(serviceMock.releaseHeldFrame).not.toHaveBeenCalled();
    });

    test('shows players the live scene again once the presented tab has loaded', async () => {
      const { view, atlasStore, tavern } = await presentTavernThenBrowse();
      view.tabMetaStore.getState().setActiveTab(tavern);
      atlasStore.setState({ mapLoaded: false, isMapLoading: true, mapPath: TAVERN });
      await flush();
      expect(serviceMock.releaseHeldFrame).not.toHaveBeenCalled();
      atlasStore.setState({ mapLoaded: true, isMapLoading: false });
      await waitForRelease(atlasStore);
      expect(serviceMock.releaseHeldFrame).toHaveBeenCalledTimes(1);
    });
  });

  test('restores the presented scene into the existing popout and returns the DM to their tab', async () => {
    const { view } = createFakeView();
    const tavern = view.tabMetaStore.getState().addTab('maps/tavern.md', 'Tavern');
    const dungeon = view.tabMetaStore.getState().addTab('maps/dungeon.md', 'Dungeon');
    const player = {
      getState: () => ({ tabId: tavern, filePath: 'maps/tavern.md', frozen: true, camera: { centerX: 10, centerY: 20, scale: 2 } }),
      contentEl: document.createElement('div'),
      isClosed: false,
    };
    const app = deviceApp([{ view }]);
    serviceMock.freezeCamera.mockImplementationOnce(() => playerWindowStore.setState({ isFrozen: true }));

    await restorePlayerWindow(app, player as LocalPlayerView);

    expect(serviceMock.openLeaf).not.toHaveBeenCalled();
    expect(serviceMock.attachToView).toHaveBeenCalledWith(player, frameSourceFor(view.atlasStore), { tabId: tavern, filePath: 'maps/tavern.md' });
    expect(serviceMock.freezeCamera).toHaveBeenCalledWith({ centerX: 10, centerY: 20, scale: 2 });
    // The pause that froze it is back too, so players may not move their tokens
    expect(tableControlsStore.getState().paused).toBe(true);
    tableControlsStore.setState({ paused: false });
    expect(view.tabMetaStore.getState().activeTabId).toBe(dungeon);
    // A window saved before the presented scene was kept on its own brings its scene along
    expect(presentedSceneOf(app).get()).toEqual({ tabId: tavern, filePath: 'maps/tavern.md' });
  });

  test('does not show a different scene when the saved scene can no longer be loaded', async () => {
    const { view } = createFakeView();
    const tavern = view.tabMetaStore.getState().addTab('maps/tavern.md', 'Tavern');
    view.tabMetaStore.getState().addTab('maps/dungeon.md', 'Dungeon');
    view.switchToTab.mockImplementation(async () => {});
    const player = {
      getState: () => ({ tabId: tavern, filePath: 'maps/tavern.md', frozen: false }),
      contentEl: document.createElement('div'),
      isClosed: false,
    };
    await restorePlayerWindow(deviceApp([{ view }]), player as LocalPlayerView);
    expect(serviceMock.attachToView).not.toHaveBeenCalled();
    expect(player.contentEl.textContent).toContain('could not be loaded');
  });

  test('presenting another tab re-targets the open window instead of reopening it', async () => {
    const { view } = createFakeView();
    const tavern = view.tabMetaStore.getState().addTab('maps/tavern.md', 'Tavern');
    const dungeon = view.tabMetaStore.getState().addTab('maps/dungeon.md', 'Dungeon');
    serviceMock.isWindowOpen.mockReturnValue(true);

    await presentTab(app, view, tavern);
    await presentTab(app, view, dungeon);

    expect(serviceMock.openLeaf).not.toHaveBeenCalled();
    expect(serviceMock.presentCanvas).toHaveBeenLastCalledWith(frameSourceFor(view.atlasStore), dungeon);
    expect(presentedSceneOf(app).get()?.tabId).toBe(dungeon);
    expect(playerWindowStore.getState().shownTabId).toBe(dungeon);
  });

  test('lets the player window release the presented view when it closes', async () => {
    const { view, atlasStore } = createFakeView();
    const tavern = view.tabMetaStore.getState().addTab('maps/tavern.md', 'Tavern');
    const dungeon = view.tabMetaStore.getState().addTab('maps/dungeon.md', 'Dungeon');

    await presentTab(app, view, tavern);
    await presentTab(app, view, dungeon);
    expect(view.register).toHaveBeenCalledTimes(1);

    const onClose = view.register.mock.calls[0][0] as () => void;
    onClose();

    expect(serviceMock.releaseSource).toHaveBeenCalledWith(atlasStore);
    // The closed view's tab watcher is gone: its tab changes no longer reach the window
    serviceMock.holdCurrentFrame.mockClear();
    view.tabMetaStore.getState().setActiveTab(tavern);
    expect(serviceMock.holdCurrentFrame).not.toHaveBeenCalled();
  });

  describe('without the player window', () => {
    const TAVERN = 'maps/tavern.md';
    const DUNGEON = 'maps/dungeon.md';

    /** A player window leaf as Obsidian opens it, saved on `session`. */
    function playerLeaf(session: { tabId: string; filePath: string; frozen: boolean; camera?: unknown }): LocalPlayerView {
      return { getState: () => session, updateSession: vi.fn(), contentEl: document.createElement('div'), isClosed: false } as unknown as LocalPlayerView;
    }

    test('opens the player window on the scene when players see it nowhere', async () => {
      serviceMock.isWindowOpen.mockReturnValue(false);
      const { view } = createFakeView();
      const tavern = view.tabMetaStore.getState().addTab(TAVERN, 'Tavern');
      const dungeon = view.tabMetaStore.getState().addTab(DUNGEON, 'Dungeon');
      view.tabMetaStore.getState().setActiveTab(tavern);
      app = deviceApp([{ view }]);
      const player = playerLeaf({ tabId: dungeon, filePath: DUNGEON, frozen: false });
      serviceMock.openLeaf.mockResolvedValueOnce(player);
      serviceMock.attachToView.mockImplementationOnce(() => serviceMock.isWindowOpen.mockReturnValue(true));

      await presentTab(app, view, dungeon);

      expect(serviceMock.openLeaf).toHaveBeenCalledWith(app, { tabId: dungeon, filePath: DUNGEON });
      expect(serviceMock.attachToView).toHaveBeenCalledWith(player, frameSourceFor(view.atlasStore), { tabId: dungeon, filePath: DUNGEON });
      expect(presentedSceneOf(app).get()).toEqual({ tabId: dungeon, filePath: DUNGEON });
      // Kept on this device, so a reload still presents it
      expect(app.stored.get(PRESENTED_SCENE_KEY)).toEqual({ tabId: dungeon, filePath: DUNGEON });
      expect(vi.mocked(Notice)).toHaveBeenLastCalledWith('Player view shows Dungeon');
    });

    test('opens no window while another plugin shows the presented scene, which follows the scene', async () => {
      serviceMock.isWindowOpen.mockReturnValue(false);
      const { view } = createFakeView();
      const tavern = view.tabMetaStore.getState().addTab(TAVERN, 'Tavern');
      const dungeon = view.tabMetaStore.getState().addTab(DUNGEON, 'Dungeon');
      view.tabMetaStore.getState().setActiveTab(tavern);
      const presented = presentedSceneOf(app);
      const stopShowing = presented.showElsewhere();
      const changes = vi.fn();
      presented.onChange(changes);

      await presentTab(app, view, dungeon);

      expect(serviceMock.openLeaf).not.toHaveBeenCalled();
      expect(serviceMock.presentCanvas).not.toHaveBeenCalled();
      expect(changes).toHaveBeenCalledWith({ tabId: dungeon, filePath: DUNGEON });
      expect(vi.mocked(Notice)).toHaveBeenLastCalledWith('Players see Dungeon; the local player window stays closed');
      // Browsing other tabs holds nothing: there is no window to hold a frame in
      view.tabMetaStore.getState().setActiveTab(tavern);
      expect(serviceMock.holdCurrentFrame).not.toHaveBeenCalled();

      // Once it stops, presenting opens the player window again
      stopShowing();
      await presentTab(app, view, tavern);
      expect(serviceMock.openLeaf).toHaveBeenCalledOnce();
    });

    test('opens the player window on request while another plugin shows the presented scene', async () => {
      serviceMock.isWindowOpen.mockReturnValue(false);
      const { view } = createFakeView();
      const dungeon = view.tabMetaStore.getState().addTab(DUNGEON, 'Dungeon');
      app = deviceApp([{ view }]);
      presentedSceneOf(app).showElsewhere();
      const player = playerLeaf({ tabId: dungeon, filePath: DUNGEON, frozen: false });
      serviceMock.openLeaf.mockResolvedValueOnce(player);
      serviceMock.attachToView.mockImplementationOnce(() => serviceMock.isWindowOpen.mockReturnValue(true));

      await presentTab(app, view, dungeon, { openWindow: true });

      expect(serviceMock.openLeaf).toHaveBeenCalledWith(app, { tabId: dungeon, filePath: DUNGEON });
      expect(serviceMock.attachToView).toHaveBeenCalledWith(player, frameSourceFor(view.atlasStore), { tabId: dungeon, filePath: DUNGEON });
      expect(vi.mocked(Notice)).toHaveBeenLastCalledWith('Player view shows Dungeon');
    });

    test('says the scene waits for the player window when the window could not be opened', async () => {
      serviceMock.isWindowOpen.mockReturnValue(false);
      const { view } = createFakeView();
      const dungeon = view.tabMetaStore.getState().addTab(DUNGEON, 'Dungeon');

      await presentTab(app, view, dungeon);

      expect(presentedSceneOf(app).get()).toEqual({ tabId: dungeon, filePath: DUNGEON });
      expect(vi.mocked(Notice)).toHaveBeenLastCalledWith('Players will see Dungeon when you open the player window');
    });

    test('opening the window later shows the presented scene, and the window then holds while the DM browses', async () => {
      serviceMock.isWindowOpen.mockReturnValue(false);
      const fake = createFakeView();
      const { view } = fake;
      const tavern = view.tabMetaStore.getState().addTab(TAVERN, 'Tavern');
      const dungeon = view.tabMetaStore.getState().addTab(DUNGEON, 'Dungeon');
      app = deviceApp([{ view }]);
      await presentTab(app, view, dungeon);
      await view.switchToTab(tavern);
      const player = playerLeaf({ tabId: dungeon, filePath: DUNGEON, frozen: false });
      serviceMock.openLeaf.mockResolvedValueOnce(player);
      serviceMock.attachToView.mockImplementationOnce(() => {
        serviceMock.isWindowOpen.mockReturnValue(true);
        playerWindowStore.setState({ shownTabId: dungeon, isOpen: true });
      });

      await openPlayerWindow(app);

      expect(serviceMock.openLeaf).toHaveBeenCalledWith(app, { tabId: dungeon, filePath: DUNGEON });
      expect(serviceMock.attachToView).toHaveBeenCalledWith(player, frameSourceFor(fake.view.atlasStore), { tabId: dungeon, filePath: DUNGEON });
      // The DM is back on the tab they were working on, and players keep the presented scene meanwhile
      expect(view.tabMetaStore.getState().activeTabId).toBe(tavern);
      serviceMock.holdCurrentFrame.mockClear();
      view.tabMetaStore.getState().setActiveTab(dungeon);
      view.tabMetaStore.getState().setActiveTab(tavern);
      expect(serviceMock.holdCurrentFrame).toHaveBeenCalledTimes(1);

      // Presenting another scene moves the open window there
      await presentTab(app, view, tavern);
      expect(serviceMock.presentCanvas).toHaveBeenLastCalledWith(frameSourceFor(fake.view.atlasStore), tavern);
      expect(presentedSceneOf(app).get()?.tabId).toBe(tavern);
    });

    test('opening the window with nothing presented presents the active map first', async () => {
      serviceMock.isWindowOpen.mockReturnValue(false);
      const { view } = createFakeView();
      const tavern = view.tabMetaStore.getState().addTab(TAVERN, 'Tavern');
      app = deviceApp([{ view }]);
      (app.workspace as unknown as { getActiveViewOfType: () => unknown }).getActiveViewOfType = () => view;

      await openPlayerWindow(app);

      expect(presentedSceneOf(app).get()).toEqual({ tabId: tavern, filePath: TAVERN });
      expect(serviceMock.openLeaf).toHaveBeenCalledWith(app, { tabId: tavern, filePath: TAVERN });
    });

    test('a window waiting for its scene takes the scene presented now', async () => {
      serviceMock.isWindowOpen.mockReturnValue(false);
      const { view } = createFakeView();
      const cave = view.tabMetaStore.getState().addTab(TAVERN, 'Tavern');
      app = deviceApp([{ view }]);
      const waiting = playerLeaf({ tabId: 'tab-closed', filePath: 'maps/closed.md', frozen: false });
      serviceMock.openPlayerView.mockReturnValueOnce(waiting);

      await presentTab(app, view, cave);

      expect(serviceMock.openLeaf).not.toHaveBeenCalled();
      expect(serviceMock.attachToView).toHaveBeenCalledWith(waiting, frameSourceFor(view.atlasStore), { tabId: cave, filePath: TAVERN });
    });

    test('opens no second window while one is open', async () => {
      const { view } = createFakeView();
      app = deviceApp([{ view }]);
      await openPlayerWindow(app);
      expect(serviceMock.openLeaf).not.toHaveBeenCalled();
    });

    test('a restored window shows the scene presented since it closed, on the DM\'s camera', async () => {
      const { view } = createFakeView();
      const tavern = view.tabMetaStore.getState().addTab(TAVERN, 'Tavern');
      const dungeon = view.tabMetaStore.getState().addTab(DUNGEON, 'Dungeon');
      app = deviceApp([{ view }]);
      presentedSceneOf(app).set({ tabId: dungeon, filePath: DUNGEON });
      const player = playerLeaf({ tabId: tavern, filePath: TAVERN, frozen: true, camera: { centerX: 1, centerY: 2, scale: 3 } });

      await restorePlayerWindow(app, player);

      expect(serviceMock.attachToView).toHaveBeenCalledWith(player, frameSourceFor(view.atlasStore), { tabId: dungeon, filePath: DUNGEON });
      expect(serviceMock.freezeCamera).not.toHaveBeenCalled();
      // The camera saved for the scene it showed is not kept for this one, where a later freeze would take it up
      expect(player.updateSession).toHaveBeenCalledWith({ camera: null, frozen: false });
    });

    test('finds the presented scene by its file when its tab id was made anew', async () => {
      const { view } = createFakeView();
      const dungeon = view.tabMetaStore.getState().addTab(DUNGEON, 'Dungeon');
      app = deviceApp([{ view }]);
      presentedSceneOf(app).set({ tabId: 'tab-gone', filePath: DUNGEON });

      await restorePlayerWindow(app, playerLeaf({ tabId: 'tab-gone', filePath: DUNGEON, frozen: false }));

      expect(serviceMock.attachToView).toHaveBeenCalledWith(expect.anything(), frameSourceFor(view.atlasStore), { tabId: dungeon, filePath: DUNGEON });
      expect(presentedSceneOf(app).get()).toEqual({ tabId: dungeon, filePath: DUNGEON });
    });
  });
});

describe('the presented level', () => {
  const levels = [
    { id: 'ground', name: 'Ground', elevation: { bottom: 0, top: 10 }, background: null },
    { id: 'upper', name: 'Upper', elevation: { bottom: 10, top: 20 }, background: null },
  ];

  beforeEach(() => {
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(0), 0));
    resetPlayerWindowStore();
    serviceMock.isWindowOpen.mockReturnValue(true);
    Object.values(serviceMock).forEach((fn) => fn.mockClear());
  });

  test('holds the players\' frame while the DM shows another level of the presented tab, and shows it live again on the presented one', async () => {
    const app = deviceApp();
    const { view, atlasStore } = createFakeView();
    view.app = app;
    // A map image that shows whichever level is asked for at once
    view.serviceManager.getRendererService().getRenderer().getMapImage = () => null;
    const store = atlasStore as unknown as ReturnType<typeof createStore<Record<string, unknown>>>;
    store.setState({ mapPath: 'maps/tower.md', levels, viewedLevel: 'ground', setViewedLevel: (id: string) => store.setState({ viewedLevel: id }) });
    const tower = view.tabMetaStore.getState().addTab('maps/tower.md', 'Tower');

    await presentTab(app, view, tower, { levelId: 'upper' });

    expect(presentedSceneOf(app).get()).toEqual({ tabId: tower, filePath: 'maps/tower.md', levelId: 'upper' });
    expect(store.getState().viewedLevel).toBe('upper');
    expect(shownSource().canRender?.()).toBe(true);
    expect(vi.mocked(Notice)).toHaveBeenLastCalledWith('Player view shows Tower: Upper');

    store.setState({ viewedLevel: 'ground' });
    expect(serviceMock.holdCurrentFrame).toHaveBeenCalled();
    expect(shownSource().canRender?.()).toBe(false);

    store.setState({ viewedLevel: 'upper' });
    await waitForRelease(atlasStore);
    expect(shownSource().canRender?.()).toBe(true);
  });

  test('shows players the level the DM views live again once the presented level is deleted into it', async () => {
    const app = deviceApp();
    const { view, atlasStore } = createFakeView();
    view.app = app;
    view.serviceManager.getRendererService().getRenderer().getMapImage = () => null;
    const store = atlasStore as unknown as ReturnType<typeof createStore<Record<string, unknown>>>;
    store.setState({ mapPath: 'maps/tower.md', levels, viewedLevel: 'upper', setViewedLevel: (id: string) => store.setState({ viewedLevel: id }) });
    const tower = view.tabMetaStore.getState().addTab('maps/tower.md', 'Tower');
    await presentTab(app, view, tower, { levelId: 'upper' });
    store.setState({ viewedLevel: 'ground' });
    expect(serviceMock.holdCurrentFrame).toHaveBeenCalled();
    serviceMock.releaseHeldFrame.mockClear();

    // The upper floor is deleted while the DM views the ground floor, which takes its objects
    store.setState({ levels: [levels[0]] });
    presentLevelInsteadOf(view, 'upper', 'ground');

    expect(presentedSceneOf(app).get()?.levelId).toBe('ground');
    await waitForRelease(atlasStore);
  });

  test('shows players the presented level live again once its map has loaded, after the DM came back to it before it had', async () => {
    const app = deviceApp();
    const { view } = createFakeView();
    view.app = app;
    const store = createStore(subscribeWithSelector<Record<string, unknown>>(() => ({
      isMapLoading: false, mapLoaded: true, mapPath: 'maps/tower.md', background: 'maps/ground.png', grid: null,
      levels: [{ ...levels[0], background: 'maps/ground.png' }, { ...levels[1], background: 'maps/upper.png' }],
      viewedLevel: 'ground', setViewedLevel: (id: string) => store.setState({ viewedLevel: id }),
    })));
    view.atlasStore = store;
    // A map image whose loads finish when the test says so
    const loads: Array<() => void> = [];
    const mapImage = { load: vi.fn(() => new Promise<void>((done) => loads.push(done))), mapStretch: NO_STRETCH, setStretch: vi.fn() };
    view.serviceManager.getRendererService().getRenderer().getMapImage = () => mapImage;
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const vault = { vault: { getAbstractFileByPath: () => null } } as unknown as App;
    const stopFollowing = MapController.followBackground(vault, store as never, mapImage as never);
    const finishLoad = async (): Promise<void> => {
      await vi.waitFor(() => expect(loads).toHaveLength(1));
      loads.shift()?.();
      await flush();
    };
    const tower = view.tabMetaStore.getState().addTab('maps/tower.md', 'Tower');

    const presenting = presentTab(app, view, tower, { levelId: 'upper' });
    await finishLoad();
    await presenting;
    store.setState({ viewedLevel: 'ground' });
    await finishLoad();
    serviceMock.holdCurrentFrame.mockClear();
    serviceMock.releaseHeldFrame.mockClear();

    store.setState({ viewedLevel: 'upper' });
    await flush();
    expect(serviceMock.releaseHeldFrame).not.toHaveBeenCalled();
    expect(shownSource().canRender?.()).toBe(false);

    await finishLoad();
    await waitForRelease(store);
    expect(shownSource().canRender?.()).toBe(true);
    stopFollowing();
  });

  test('presents another level with the eye: players keep their frame until its map has loaded, then see it live', async () => {
    const app = deviceApp();
    const { view } = createFakeView();
    view.app = app;
    const store = createStore(subscribeWithSelector<Record<string, unknown>>(() => ({
      isMapLoading: false, mapLoaded: true, mapPath: 'maps/tower.md', background: 'maps/ground.png', grid: null,
      levels: [{ ...levels[0], background: 'maps/ground.png' }, { ...levels[1], background: 'maps/upper.png' }],
      viewedLevel: 'upper', setViewedLevel: (id: string) => store.setState({ viewedLevel: id }),
    })));
    view.atlasStore = store;
    const loads: Array<() => void> = [];
    const mapImage = { load: vi.fn(() => new Promise<void>((done) => loads.push(done))), mapStretch: NO_STRETCH, setStretch: vi.fn() };
    view.serviceManager.getRendererService().getRenderer().getMapImage = () => mapImage;
    const vault = { vault: { getAbstractFileByPath: () => null } } as unknown as App;
    const stopFollowing = MapController.followBackground(vault, store as never, mapImage as never);
    const finishLoad = async (): Promise<void> => {
      await vi.waitFor(() => expect(loads).toHaveLength(1));
      loads.shift()?.();
      await flush();
    };
    const tower = view.tabMetaStore.getState().addTab('maps/tower.md', 'Tower');
    // Players see the ground floor live, its map shown
    store.setState({ viewedLevel: 'ground' });
    await finishLoad();
    await presentTab(app, view, tower);
    expect(shownSource().canRender?.()).toBe(true);
    serviceMock.holdCurrentFrame.mockClear();
    serviceMock.presentCanvas.mockClear();

    // The eye on the upper floor: the view goes there, its map still loading
    const presenting = presentTab(app, view, tower, { levelId: 'upper' });
    await vi.waitFor(() => expect(loads).toHaveLength(1));
    expect(serviceMock.holdCurrentFrame).toHaveBeenCalled();
    await presenting;
    expect(presentedSceneOf(app).get()?.levelId).toBe('upper');
    expect(serviceMock.presentCanvas).toHaveBeenCalledTimes(1);
    // Shown live again, but nothing is rendered while the ground floor's map stands under the upper floor's objects
    expect(shownSource().canRender?.()).toBe(false);

    await finishLoad();
    expect(shownSource().canRender?.()).toBe(true);
    stopFollowing();
  });

  test('a restored window takes up its frozen camera only on the level it was frozen on', async () => {
    for (const [frozenOn, kept] of [['upper', true], ['ground', false]] as const) {
      Object.values(serviceMock).forEach((fn) => fn.mockClear());
      const { view, atlasStore } = createFakeView();
      const store = atlasStore as unknown as ReturnType<typeof createStore<Record<string, unknown>>>;
      store.setState({ mapPath: 'maps/tower.md', levels, viewedLevel: 'ground', setViewedLevel: (id: string) => store.setState({ viewedLevel: id }) });
      const tower = view.tabMetaStore.getState().addTab('maps/tower.md', 'Tower');
      const app = deviceApp([{ view }]);
      presentedSceneOf(app).set({ tabId: tower, filePath: 'maps/tower.md', levelId: 'upper' });
      const camera = { centerX: 1, centerY: 2, scale: 3 };
      const player = { getState: () => ({ tabId: tower, filePath: 'maps/tower.md', frozen: true, camera, levelId: frozenOn }), updateSession: vi.fn(), contentEl: document.createElement('div'), isClosed: false };

      await restorePlayerWindow(app, player as unknown as LocalPlayerView);

      expect(store.getState().viewedLevel).toBe('upper');
      if (kept) expect(serviceMock.freezeCamera).toHaveBeenCalledWith(camera);
      else expect(player.updateSession).toHaveBeenCalledWith({ camera: null, frozen: false });
      if (!kept) expect(serviceMock.freezeCamera).not.toHaveBeenCalled();
    }
  });
});

describe('a map view reopening the presented scene', () => {
  const TAVERN = 'maps/tavern.md';
  let app: ReturnType<typeof deviceApp>;

  beforeEach(() => {
    app = deviceApp();
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(0), 0));
    resetPlayerWindowStore();
    serviceMock.isWindowOpen.mockReturnValue(true);
    Object.values(serviceMock).forEach((fn) => fn.mockClear());
    serviceMock.awaitsSource.mockReturnValue(false);
  });

  /** Tavern is presented from a map view that then closes: players keep its last frame. */
  async function presentTavernThenClose(): Promise<string> {
    const { view } = createFakeView();
    const tavern = view.tabMetaStore.getState().addTab(TAVERN, 'Tavern');
    await presentTab(app, view, tavern);
    (view.register.mock.calls[0][0] as () => void)();
    expect(serviceMock.releaseSource).toHaveBeenCalledWith(view.atlasStore);
    serviceMock.awaitsSource.mockReturnValue(true);
    serviceMock.presentCanvas.mockClear();
    return tavern;
  }

  /** A newly opened map view following the presented scene, with `tabs` and the first of them active, loading nothing yet. */
  function openView(tabs: Array<{ id?: string; filePath: string }>): FakeView & { stop: () => void } {
    const fake = createFakeView();
    fake.atlasStore.setState({ mapLoaded: false, isMapLoading: true, mapPath: null });
    fake.view.tabMetaStore.setState({
      tabs: tabs.map(({ id, filePath }, index) => ({ id: id ?? `tab-${index}`, filePath, displayName: filePath, isLoaded: true, isDirty: false })),
      activeTabId: tabs[0]?.id ?? 'tab-0',
    });
    return { ...fake, stop: followPresentedScene(app, fake.view) };
  }

  const load = (fake: FakeView, mapPath: string): void => fake.atlasStore.setState({ mapPath, mapLoaded: true, isMapLoading: false });

  test('shows players the presented scene live again once a view has loaded it', async () => {
    const tavern = await presentTavernThenClose();
    const reopened = openView([{ id: tavern, filePath: TAVERN }]);

    load(reopened, TAVERN);
    await waitForRelease(reopened.atlasStore);

    // The reopened view is the one players follow now, and lets go of them when it closes
    expect(serviceMock.presentCanvas).not.toHaveBeenCalled();
    expect(reopened.view.register).toHaveBeenCalledTimes(1);
    expect(presentedSceneOf(app).get()).toEqual({ tabId: tavern, filePath: TAVERN });
  });

  test('takes the scene up by its file when its tab id was made anew', async () => {
    await presentTavernThenClose();
    const reopened = openView([{ id: 'fresh-tab', filePath: TAVERN }]);

    load(reopened, TAVERN);
    await vi.waitFor(() => expect(serviceMock.presentCanvas).toHaveBeenCalledWith(frameSourceFor(reopened.atlasStore), 'fresh-tab'));

    expect(presentedSceneOf(app).get()).toEqual({ tabId: 'fresh-tab', filePath: TAVERN });
  });

  test('shows players the presented scene again once its closed tab is opened anew in the same view', async () => {
    const fake = createFakeView();
    const tavern = fake.view.tabMetaStore.getState().addTab(TAVERN, 'Tavern');
    fake.view.tabMetaStore.getState().addTab('maps/dungeon.md', 'Dungeon', false);
    load(fake, TAVERN);
    const stop = followPresentedScene(app, fake.view);
    await presentTab(app, fake.view, tavern);
    serviceMock.presentCanvas.mockClear();

    // The tab closes and the view moves on to Dungeon: the window lets go of the view
    fake.view.tabMetaStore.getState().removeTab(tavern);
    fake.atlasStore.setState({ mapLoaded: false, isMapLoading: true });
    load(fake, 'maps/dungeon.md');
    expect(serviceMock.releaseSource).toHaveBeenCalledWith(fake.atlasStore);
    serviceMock.awaitsSource.mockReturnValue(true);

    const reopened = fake.view.tabMetaStore.getState().addTab(TAVERN, 'Tavern');
    fake.atlasStore.setState({ mapLoaded: false, isMapLoading: true });
    load(fake, TAVERN);
    await vi.waitFor(() => expect(serviceMock.presentCanvas).toHaveBeenCalledWith(frameSourceFor(fake.atlasStore), reopened));
    expect(presentedSceneOf(app).get()).toEqual({ tabId: reopened, filePath: TAVERN });
    stop();
  });

  test('lets go of the view when the presented tab closes behind another', async () => {
    const fake = createFakeView();
    const tavern = fake.view.tabMetaStore.getState().addTab(TAVERN, 'Tavern');
    const dungeon = fake.view.tabMetaStore.getState().addTab('maps/dungeon.md', 'Dungeon', false);
    await presentTab(app, fake.view, tavern);
    fake.view.tabMetaStore.getState().setActiveTab(dungeon);
    expect(serviceMock.releaseSource).not.toHaveBeenCalled();

    fake.view.tabMetaStore.getState().removeTab(tavern);
    expect(serviceMock.releaseSource).toHaveBeenCalledWith(fake.atlasStore);
  });

  test('never shows players another scene the view loads', async () => {
    await presentTavernThenClose();
    const reopened = openView([{ filePath: 'maps/dungeon.md' }, { filePath: TAVERN }]);

    load(reopened, 'maps/dungeon.md');
    await flush();

    expect(serviceMock.releaseHeldFrame).not.toHaveBeenCalled();
    expect(serviceMock.presentCanvas).not.toHaveBeenCalled();
  });

  test('leaves a window that still has its map view alone', async () => {
    const tavern = await presentTavernThenClose();
    serviceMock.awaitsSource.mockReturnValue(false);
    const other = openView([{ id: tavern, filePath: TAVERN }]);

    load(other, TAVERN);
    await flush();

    expect(serviceMock.releaseHeldFrame).not.toHaveBeenCalled();
    expect(serviceMock.presentCanvas).not.toHaveBeenCalled();
  });

  test('stops following once the view has closed', async () => {
    const tavern = await presentTavernThenClose();
    const reopened = openView([{ id: tavern, filePath: TAVERN }]);
    reopened.stop();

    load(reopened, TAVERN);
    await flush();

    expect(serviceMock.releaseHeldFrame).not.toHaveBeenCalled();
  });
});

describe('presenting a scene on Obsidian mobile, which has no player window', () => {
  const TAVERN = 'maps/tavern.md';
  let app: ReturnType<typeof deviceApp>;

  /** A view whose store tells when it was asked to become the players' picture. */
  function tabletView(): { view: FakeView['view']; tavern: string; enterTableMode: ReturnType<typeof vi.fn> } {
    const { view, atlasStore } = createFakeView();
    const enterTableMode = vi.fn();
    atlasStore.setState({ enterTableMode } as unknown as Partial<SceneState>);
    return { view, tavern: view.tabMetaStore.getState().addTab(TAVERN, 'Tavern'), enterTableMode };
  }

  beforeEach(() => {
    app = deviceApp();
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(0), 0));
    resetPlayerWindowStore();
    Object.values(serviceMock).forEach((fn) => fn.mockClear());
    serviceMock.isWindowOpen.mockReturnValue(false);
    vi.mocked(Notice).mockClear();
    platform.desktop = false;
    setPlatformSource(() => !platform.desktop);
    return () => {
      platform.desktop = true;
      setPlatformSource(() => false);
    };
  });

  test('the view becomes the players\' picture (Table mode), and the scene is the presented one as on desktop', async () => {
    const { view, tavern, enterTableMode } = tabletView();
    const changes = vi.fn();
    presentedSceneOf(app).onChange(changes);

    await presentTab(app, view, tavern);

    expect(enterTableMode).toHaveBeenCalledOnce();
    expect(presentedSceneOf(app).get()).toEqual({ tabId: tavern, filePath: TAVERN });
    expect(changes).toHaveBeenCalledWith({ tabId: tavern, filePath: TAVERN });
    expect(app.stored.get(PRESENTED_SCENE_KEY)).toEqual({ tabId: tavern, filePath: TAVERN });
    // No window is opened, and nothing is announced over the players' picture
    expect(serviceMock.openLeaf).not.toHaveBeenCalled();
    expect(vi.mocked(Notice)).not.toHaveBeenCalled();
  });

  test('stays the GM\'s view while players see the scene elsewhere (an online table), and says so without a window', async () => {
    const { view, tavern, enterTableMode } = tabletView();
    presentedSceneOf(app).showElsewhere();

    await presentTab(app, view, tavern);

    expect(enterTableMode).not.toHaveBeenCalled();
    expect(presentedSceneOf(app).get()).toEqual({ tabId: tavern, filePath: TAVERN });
    expect(vi.mocked(Notice)).toHaveBeenLastCalledWith('Players see Tavern');
  });

  test('a scene that failed to load is neither presented nor shown to the table', async () => {
    const { view, tavern, enterTableMode } = tabletView();
    view.atlasStore.setState({ mapLoaded: false });

    await presentTab(app, view, tavern);

    expect(enterTableMode).not.toHaveBeenCalled();
    expect(presentedSceneOf(app).get()).toBeNull();
  });

  test('on desktop the same press opens the player window and never Table mode', async () => {
    platform.desktop = true;
    const { view, tavern, enterTableMode } = tabletView();
    app = deviceApp([{ view }]);

    await presentTab(app, view, tavern);

    expect(serviceMock.openLeaf).toHaveBeenCalledWith(app, { tabId: tavern, filePath: TAVERN });
    expect(enterTableMode).not.toHaveBeenCalled();
  });
});
