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
import { useViewCover } from '../../src/app/react/viewCover';

const context = vi.hoisted(() => ({
  settings: null as unknown,
  app: null as unknown,
}));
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
  isDMScreenOpen: false, isCommandPaletteOpen: false, isAssetManagerOpen: false, isHotkeyHelpOpen: false, isGridSettingsOpen: false,
  isGridAlignmentOpen: false, dungeonGenerator: null,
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
function mapLeaf(): { leaf: WorkspaceLeaf; app: App; reactRoot: HTMLElement; viewEl: HTMLElement } {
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
  return { leaf, app: { workspace } as unknown as App, reactRoot, viewEl: view.containerEl };
}

/** A plugin's floating panel in the host, laid over `box`. */
function panelOver(host: HTMLElement, box: DOMRect): HTMLElement {
  const panel = host.createDiv({ cls: 'stand-in-panel' });
  // Inside the view, so every point of it can be asked for what lies there.
  const left = Math.max(8, box.left - 40);
  const top = Math.max(8, box.top - 20);
  const right = Math.min(1192, box.right + 40);
  const bottom = Math.min(752, box.bottom + 200);
  panel.style.cssText = `position: absolute; left: ${left}px; top: ${top}px; width: ${right - left}px; height: ${bottom - top}px; background: #345`;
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
    state.isDMScreenOpen = false;
    act(() => root.unmount());
    resetPlayerWindowStore();
    releaseOverlayHosts();
    document.body.empty();
    style.remove();
  });

  /** The map's interface as `UIRoot` has it here: the player window's bar, the DM screen while the store has it open, and the view's cover mark. */
  function MapInterface({ viewEl }: { viewEl: HTMLElement }): React.JSX.Element {
    useViewCover(viewEl);
    return React.createElement(React.Fragment, null,
      React.createElement(PlayerWindowBar, { view: null }),
      state.isDMScreenOpen ? React.createElement(DMScreen, { isOpen: true, onClose: () => undefined }) : null);
  }

  async function setUp() {
    const { app, reactRoot, viewEl } = mapLeaf();
    root = createRoot(reactRoot);
    const draw = async (): Promise<void> => {
      await act(async () => root.render(React.createElement(MapInterface, { viewEl })));
      await new Promise((resolve) => setTimeout(resolve, 400));
    };
    await draw();
    const host = (await createAtlasApi(app, () => app, '1.0.0', { openAssetManager: () => undefined, openStartPage: () => Promise.resolve(null) }).views.overlayHost())!;
    return { host, draw, viewEl };
  }

  /** The player window is open, and shows a handout: the bar has its take-back. */
  function handoutShown(): void {
    playerWindowStore.setState({ isOpen: true });
    const images = new ImageDisplayService(context.app as App);
    const playerDocument = document.implementation.createHTMLDocument('player');
    Reflect.apply(Reflect.get(images, 'createImageDisplay') as () => void, images, [Object.assign(new EventTarget(), { document: playerDocument }), 'blob:handout', 'handout.png']);
  }

  const points = (element: Element): Array<[number, number]> => {
    const box = element.getBoundingClientRect();
    return [[box.left + 4, box.top + 4], [box.right - 4, box.top + 4], centre(element), [box.left + 4, box.bottom - 4], [box.right - 4, box.bottom - 4]];
  };

  it('stands above the map\'s interface, as Atlas\'s own floating panels do: over the player window bar, its take-back included', async () => {
    handoutShown();
    const { host } = await setUp();
    const buttons = [...document.querySelectorAll<HTMLElement>('.atlas-player-window-bar button')];
    expect(buttons.map((button) => button.querySelector('.sr-only')?.textContent)).toContain('Take back the handout');
    const panel = panelOver(host.el, document.querySelector('.atlas-player-window-bar')!.getBoundingClientRect());
    for (const button of buttons) {
      const [x, y] = centre(button);
      expect(panel.contains(document.elementFromPoint(x, y)), `${button.querySelector('.sr-only')?.textContent} above the panel`).toBe(true);
    }
  });

  it('lies under the DM screen while it is open, everywhere over it, and stands above the interface again once it closes', async () => {
    playerWindowStore.setState({ isOpen: true });
    const { host, draw } = await setUp();
    const panel = panelOver(host.el, document.querySelector('.atlas-player-window-bar')!.getBoundingClientRect());
    state.isDMScreenOpen = true;
    await draw();
    const screen = document.querySelector('.atlas-dm-screen-wrapper')!;
    for (const [x, y] of points(panel)) expect(screen.contains(document.elementFromPoint(x, y)), `${x},${y} shows the panel`).toBe(true);
    state.isDMScreenOpen = false;
    await draw();
    for (const [x, y] of points(panel)) expect(panel.contains(document.elementFromPoint(x, y)), `${x},${y} hides the panel`).toBe(true);
    // Over the bar too: the panel stands above the interface again, not only where the interface lets presses through.
    for (const button of document.querySelectorAll('.atlas-player-window-bar button')) {
      const [x, y] = centre(button);
      expect(panel.contains(document.elementFromPoint(x, y))).toBe(true);
    }
  });

  it('stands above the open DM screen while its plugin holds the view modal, which leaves the view inert', async () => {
    const { host, draw, viewEl } = await setUp();
    const panel = panelOver(host.el, new DOMRect(300, 200, 300, 200));
    state.isDMScreenOpen = true;
    await draw();
    host.setModal(true);
    const [x, y] = centre(panel);
    expect(panel.contains(document.elementFromPoint(x, y))).toBe(true);
    // An inert view is never hit: let it be hit again for a moment, to see that the panel is drawn above it all the same.
    viewEl.inert = false;
    expect(panel.contains(document.elementFromPoint(x, y))).toBe(true);
    viewEl.inert = true;
    host.setModal(false);
    expect(document.querySelector('.atlas-dm-screen-wrapper')!.contains(document.elementFromPoint(x, y))).toBe(true);
  });
});
