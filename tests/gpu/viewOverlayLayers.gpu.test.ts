import '../setup/obsidianDom';
import '../../styles/main.scss';
import React from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import { createInMemoryApp } from '../mocks/inMemoryVault';
import { View, WorkspaceLeaf, type App } from 'obsidian';
import { createAtlasApi } from '../../src/app/api/atlasApi';
import { releaseOverlayHosts } from '../../src/app/api/viewOverlay';
import { ATLAS_VIEW_TYPE } from '../../src/app/atlasViewType';
import { createUILayers } from '../../src/app/services/uiLayers';
import { SettingsService } from '../../src/app/services/SettingsService';
import { ImageDisplayService } from '../../src/app/services/ImageDisplayService';
import { playerWindowStore, resetPlayerWindowStore } from '../../src/app/stores/playerWindowStore';
import { DASHBOARD_THEME } from './dashboardTheme';

const context = vi.hoisted(() => ({
  settings: null as unknown,
  app: null as unknown,
  service: { getWindow: () => window, setCurtain: (): void => undefined, freezeCamera: (): void => undefined, unfreezeCamera: (): void => undefined, isFrozen: () => false, isWindowOpen: () => true, isTrueScale: () => false, destroy: (): void => undefined },
}));
vi.mock('../../src/app/services/PlayerWindowService', () => ({ PlayerWindowService: { getInstance: () => context.service } }));
vi.mock('../../src/app/services/PlayerWindowPresenter', () => ({ presentTab: () => undefined, openPlayerWindow: async () => undefined }));
vi.mock('../../src/app/platform/desktopOnly', () => ({ isDesktopApp: () => true, desktopOnly: <T,>(...items: T[]): T[] => items }));
vi.mock('../../src/app/services/playerWindowDisplay', () => ({ fullScreenAvailable: () => false, setPlayerWindowFullScreen: async () => undefined, refreshPlayerWindowDisplay: () => undefined }));
vi.mock('../../src/app/resources/useMapResources', () => ({ useMapResources: () => [] }));
vi.mock('../../src/app/keyboard/useMapHotkeys', async (original) => ({ ...(await original<object>()), useAtlasSettings: () => context.settings }));
vi.mock('../../src/app/react/components/dm-screen/sound/SoundPane', () => ({ SoundPane: () => null }));
vi.mock('../../src/app/react/root/AtlasUIContext', async (original) => ({ ...(await original<object>()), useAtlasUI: () => ({ app: context.app, view: {} }) }));
vi.mock('../../src/app/react/ViewStoreContext', () => ({
  useAtlasStore: (selector: (value: typeof state) => unknown) => selector(state),
  useViewStoreHook: () => state,
}));
vi.mock('events', async () => import('eventemitter3'));

const state = {
  mapPath: null, mapLoaded: true, isMapLoading: false, objects: { tokens: {} }, dmScreenPage: 'statblocks', setDMScreenPage: (): void => undefined,
  initiative: { entries: [], isActive: false, round: 0 }, dmNotePath: null, setDMNotePath: (): void => undefined, updateToken: (): void => undefined,
};

const { PlayerWindowBar } = await import('../../src/app/packages/components/player-window-bar/PlayerWindowBar');
const { default: DMScreen } = await import('../../src/app/react/components/DMScreen');

/** Obsidian's own rules for a tab's leaf and the view in it (app.css): the leaf isolates, the view's element does not. */
const LEAF = `
  .workspace-leaf { display: flex; flex-direction: column; position: relative; contain: strict; overflow: hidden; isolation: isolate; width: 1200px; height: 760px; }
  .workspace-leaf-content { width: 100%; height: 100%; overflow: hidden; position: relative; display: flex; flex-direction: column; }
  .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
`;

/** An Atlas map in a tab with its UI layer, laid out as Obsidian lays out a leaf. */
function mapLeaf(): { leaf: WorkspaceLeaf; app: App; reactRoot: HTMLElement } {
  const leaf = new WorkspaceLeaf();
  const view = new View(leaf);
  view.getViewType = () => ATLAS_VIEW_TYPE;
  view.containerEl.className = 'workspace-leaf-content';
  leaf.view = view;
  Object.assign(leaf, { loadIfDeferred: () => Promise.resolve() });
  document.body.createDiv({ cls: 'workspace-leaf mod-active' }).appendChild(view.containerEl);
  // The map itself, under everything.
  view.containerEl.createEl('canvas', { attr: { style: 'position: absolute; inset: 0; width: 100%; height: 100%' } });
  const { reactRoot } = createUILayers(view.containerEl);
  const workspace = {
    getActiveViewOfType: () => view, getLeavesOfType: (type: string) => (type === ATLAS_VIEW_TYPE ? [leaf] : []),
    revealLeaf: () => Promise.resolve(), setActiveLeaf: () => undefined, on: () => ({}), offref: () => undefined,
  };
  return { leaf, app: { workspace } as unknown as App, reactRoot };
}

/** A plugin's floating panel in the host, laid over `box`. */
function panelOver(host: HTMLElement, box: DOMRect): HTMLElement {
  const panel = host.createDiv({ cls: 'stand-in-panel' });
  panel.style.cssText = `position: absolute; left: ${box.left - 40}px; top: ${box.top - 20}px; width: ${box.width + 80}px; height: ${box.height + 200}px; background: #345`;
  return panel;
}

const centre = (element: Element): [number, number] => {
  const box = element.getBoundingClientRect();
  return [box.left + box.width / 2, box.top + box.height / 2];
};

describe('a plugin\'s panel over an Atlas map', () => {
  const style = document.createElement('style');
  style.textContent = DASHBOARD_THEME + LEAF;
  let root: Root;

  beforeEach(async () => {
    await page.viewport(1280, 800);
    context.app = createInMemoryApp().app;
    document.head.append(style);
    context.settings = new SettingsService({} as never);
  });
  afterEach(() => {
    act(() => root.unmount());
    resetPlayerWindowStore();
    releaseOverlayHosts();
    document.body.empty();
    style.remove();
  });

  async function setUp(ui: React.ReactElement) {
    const { app, reactRoot } = mapLeaf();
    root = createRoot(reactRoot);
    await act(async () => root.render(ui));
    await new Promise((resolve) => setTimeout(resolve, 400));
    const host = (await createAtlasApi(app, () => app, '1.0.0', { openAssetManager: () => undefined, openStartPage: () => Promise.resolve(null) }).views.overlayHost())!;
    return host;
  }

  it('leaves the player window bar\'s buttons above it, the take-back among them', async () => {
    // The player window is open, and shows a handout.
    playerWindowStore.setState({ isOpen: true });
    const images = new ImageDisplayService(context.app as App);
    const playerDocument = document.implementation.createHTMLDocument('player');
    Reflect.apply(Reflect.get(images, 'createImageDisplay') as () => void, images, [Object.assign(new EventTarget(), { document: playerDocument }), 'blob:handout', 'handout.png']);
    const host = await setUp(React.createElement(PlayerWindowBar, { view: null }));
    const buttons = [...document.querySelectorAll<HTMLElement>('.atlas-player-window-bar button')];
    expect(buttons.map((button) => button.querySelector('.sr-only')?.textContent)).toContain('Take back the handout');
    const bar = document.querySelector('.atlas-player-window-bar')!;
    panelOver(host.el, bar.getBoundingClientRect());
    for (const button of buttons) {
      const [x, y] = centre(button);
      expect(button.contains(document.elementFromPoint(x, y)), `${button.querySelector('.sr-only')?.textContent} is covered`).toBe(true);
    }
  });

  it('lies under the open DM screen, and above it while the plugin holds the view modal', async () => {
    const host = await setUp(React.createElement(DMScreen, { isOpen: true, onClose: () => undefined }));
    const screen = document.querySelector('.atlas-dm-screen-wrapper')!;
    const panel = panelOver(host.el, new DOMRect(300, 200, 300, 200));
    const [x, y] = centre(panel);
    expect(screen.contains(document.elementFromPoint(x, y))).toBe(true);
    host.setModal(true);
    expect(panel.contains(document.elementFromPoint(x, y))).toBe(true);
    // An inert view is never hit: let it be hit again for a moment, to see that the panel is drawn above it all the same.
    const view = screen.closest<HTMLElement>('.workspace-leaf-content')!;
    view.inert = false;
    expect(panel.contains(document.elementFromPoint(x, y))).toBe(true);
    view.inert = true;
    host.setModal(false);
    expect(screen.contains(document.elementFromPoint(x, y))).toBe(true);
  });

  it('lies over the map itself', async () => {
    const host = await setUp(React.createElement('div'));
    const panel = panelOver(host.el, new DOMRect(300, 200, 300, 200));
    const [x, y] = centre(panel);
    expect(panel.contains(document.elementFromPoint(x, y))).toBe(true);
  });
});
