// @vitest-environment jsdom
import React, { useRef, useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { App } from 'obsidian';
import { AtlasUIContext } from '../../src/app/react/root/AtlasUIContext';
import { SettingsService } from '../../src/app/services/SettingsService';
import { useMapHotkeys } from '../../src/app/keyboard/useMapHotkeys';
import { useAssetManagerEffects } from '../../src/app/packages/components/asset-manager/hooks/useAssetManagerEffects';
import { HeaderMenu } from '../../src/app/packages/components/asset-manager/components/HeaderMenu';
import { TooltipProvider } from '../../src/app/packages/components/primitives/tooltip';
import { portalHost } from '../../src/app/host/portalHost';

type EffectDeps = Parameters<typeof useAssetManagerEffects>[0];

function setup({ subModalOpen = false, changeTab = vi.fn(), toolbar = null as string | null, selectedFolders = [] as string[], menu = null as React.ReactNode } = {}) {
  const app = Object.assign(new App(), { vault: { adapter: { exists: async () => true, write: async () => {} } } }) as any;
  const settings = new SettingsService(app);
  const mapAction = vi.fn();
  function Harness() {
    const [isOpen, setOpen] = useState(false);
    const [search, setSearch] = useState('');
    const [folderIds, setFolderIds] = useState(selectedFolders);
    const modalRef = useRef<HTMLDivElement>(null);
    const containerRef = useRef<HTMLDivElement>(null);
    useMapHotkeys({ assets: () => setOpen(open => !open), move: mapAction }, 'map');
    useAssetManagerEffects({
      isOpen, onClose: () => setOpen(false), modalRef, containerRef,
      // A new callback on every render, as the manager's own is
      activeTab: 'maps', changeTab: (tab) => changeTab(tab),
      data: { app } as EffectDeps['data'],
      sel: {
        selectedAssetIds: [], setSelectedAssetIds: vi.fn(), selectedFolderIds: folderIds, setSelectedFolderIds: setFolderIds,
        setSelectedFolderId: vi.fn(), setSelectedTagIds: vi.fn(), setSpawnCounts: vi.fn(),
        navigationHistory: { clear: vi.fn(), push: vi.fn() },
      } as unknown as EffectDeps['sel'],
      crud: {
        isTokenCreatorOpen: false, isMapCreatorOpen: false, isCreateSceneModalOpen: false,
        isMoveModalOpen: false, isCreateFolderModalOpen: false, settingsModalCollectionId: null, transfer: null,
        inputModalState: { isOpen: subModalOpen }, setEditingTokens: vi.fn(),
      } as unknown as EffectDeps['crud'],
      tags: { isTagManagerOpen: false } as EffectDeps['tags'],
      statblock: { linkingStatblockAsset: null } as EffectDeps['statblock'],
    });
    return <div className="workspace-leaf mod-active"><div data-view-id="map">
      {isOpen && <div ref={modalRef} className="atlas-asset-manager-modal" tabIndex={-1} data-testid="manager">
        <div ref={containerRef}>
          {menu}
          {toolbar === null
            ? <input aria-label="Search assets" value={search} onChange={(e) => setSearch(e.target.value)} />
            : <div className="atlas-am-toolbar" data-compact={toolbar}><div className="atlas-asset-manager-search">
              <input aria-label="Search assets" value={search} onChange={(e) => setSearch(e.target.value)} />
            </div></div>}
        </div>
      </div>}
    </div></div>;
  }
  render(<AtlasUIContext.Provider value={{ app } as any}><TooltipProvider><Harness /></TooltipProvider></AtlasUIContext.Provider>);
  return { settings, mapAction, changeTab };
}

afterEach(() => { cleanup(); document.body.innerHTML = ''; });

it('opens with A and closes on the second press without reopening as the event bubbles', () => {
  setup();
  fireEvent.keyDown(document.body, { key: 'a' });
  fireEvent.keyDown(screen.getByTestId('manager'), { key: 'a' });
  expect(screen.queryByTestId('manager')).toBeNull();
});

it('uses the current custom binding to close the manager', () => {
  const { settings } = setup();
  fireEvent.keyDown(document.body, { key: 'a' });
  settings.setHotkey('assets', 'q');
  fireEvent.keyDown(screen.getByTestId('manager'), { key: 'a' });
  expect(screen.queryByTestId('manager')).not.toBeNull();
  fireEvent.keyDown(screen.getByTestId('manager'), { key: 'q' });
  expect(screen.queryByTestId('manager')).toBeNull();
});

it('keeps typing, select-all, held keys and map shortcuts from closing the manager', () => {
  const { mapAction } = setup();
  fireEvent.keyDown(document.body, { key: 'a' });
  fireEvent.keyDown(screen.getByRole('textbox'), { key: 'a' });
  const manager = screen.getByTestId('manager');
  for (const event of [{ key: 'a', metaKey: true }, { key: 'a', ctrlKey: true },
    { key: 'a', repeat: true }, { key: 'a', isComposing: true }, { key: 'v' }]) {
    fireEvent.keyDown(manager, event);
  }
  expect(screen.queryByTestId('manager')).not.toBeNull();
  expect(mapAction).not.toHaveBeenCalled();
});

it('keeps focus in the search field while typing', () => {
  setup();
  fireEvent.keyDown(document.body, { key: 'a' });
  const input = screen.getByRole('textbox');
  input.focus();
  fireEvent.change(input, { target: { value: 'g' } });
  fireEvent.change(input, { target: { value: 'go' } });
  expect(document.activeElement).toBe(input);
});

it('does not close the manager while a child dialog is open', () => {
  setup({ subModalOpen: true });
  fireEvent.keyDown(document.body, { key: 'a' });
  fireEvent.keyDown(screen.getByTestId('manager'), { key: 'a' });
  expect(screen.queryByTestId('manager')).not.toBeNull();
});

it.each(['atlas-onboarding-overlay', 'menu', 'modal-container'])('does not close through a %s overlay', (className) => {
  setup();
  fireEvent.keyDown(document.body, { key: 'a' });
  const overlay = document.createElement('div');
  overlay.className = className;
  document.body.append(overlay);
  fireEvent.keyDown(overlay, { key: 'a' });
  expect(screen.queryByTestId('manager')).not.toBeNull();
});

it('switches tabs with Tab and Shift+Tab through the tab change that resets the folder', () => {
  const { changeTab } = setup();
  fireEvent.keyDown(document, { key: 'a' });
  const manager = screen.getByTestId('manager');
  fireEvent.keyDown(manager, { key: 'Tab' });
  fireEvent.keyDown(manager, { key: 'Tab', shiftKey: true });
  expect(changeTab.mock.calls.map(([tab]) => tab)).toEqual(['encounters', 'scenes']);
});

it('leaves an Escape that a menu, picker or dialog over it took for itself', () => {
  setup();
  fireEvent.keyDown(document.body, { key: 'a' });
  const manager = screen.getByTestId('manager');
  const taken = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
  taken.preventDefault();
  manager.dispatchEvent(taken);
  expect(screen.queryByTestId('manager')).not.toBeNull();

  fireEvent.keyDown(manager, { key: 'Escape' });
  expect(screen.queryByTestId('manager')).toBeNull();
});

it('closes the menu of its own that Escape is pressed in, and itself on the next Escape', () => {
  setup({ menu: <HeaderMenu label="Create" triggerClassName="create" triggerContent="+" items={[{ key: 'token', label: 'New token', onSelect: vi.fn() }]} /> });
  fireEvent.keyDown(document.body, { key: 'a' });
  fireEvent.click(screen.getByRole('button', { name: 'Create' }), { detail: 0 });
  fireEvent.keyDown(screen.getByRole('menuitem', { name: 'New token' }), { key: 'Escape' });
  expect(screen.queryByRole('menu')).toBeNull();
  expect(screen.queryByTestId('manager')).not.toBeNull();
  fireEvent.keyDown(screen.getByTestId('manager'), { key: 'Escape' });
  expect(screen.queryByTestId('manager')).toBeNull();
});

it.each([
  ['an Obsidian menu', (): HTMLElement => document.body.createDiv({ cls: 'menu' })],
  ['a context menu of Atlas', (): HTMLElement => portalHost().createDiv({ cls: 'atlas-ctx-menu', attr: { role: 'menu' } })],
  ['a menu inside the manager', (): HTMLElement => screen.getByTestId('manager').createDiv({ attr: { role: 'menu' } })],
])('leaves Escape and Tab to %s open over it, and takes them again once it closed', (_, open) => {
  const { changeTab } = setup();
  fireEvent.keyDown(document.body, { key: 'a' });
  const manager = screen.getByTestId('manager');
  const menu = open();
  fireEvent.keyDown(manager, { key: 'Tab' });
  fireEvent.keyDown(manager, { key: 'Escape' });
  expect(changeTab).not.toHaveBeenCalled();
  expect(screen.queryByTestId('manager')).not.toBeNull();

  menu.remove();
  fireEvent.keyDown(manager, { key: 'Tab' });
  expect(changeTab).toHaveBeenCalledWith('encounters');
  fireEvent.keyDown(manager, { key: 'Escape' });
  expect(screen.queryByTestId('manager')).toBeNull();
});

it.each([
  ['in the layer Atlas lays over the view for plugins', (): HTMLElement => document.querySelector('.workspace-leaf')!.createDiv({ cls: 'atlas-vtt-plugin atlas-plugin-overlay' })],
  ['elsewhere in the page', (): HTMLElement => document.body],
])('takes Escape and Tab while another plugin\'s element that calls itself a menu stands %s, open or not', (_, parent) => {
  const { changeTab } = setup();
  fireEvent.keyDown(document.body, { key: 'a' });
  parent().createDiv({ cls: 'asi-reader-side__marks', attr: { role: 'menu' } });
  const manager = screen.getByTestId('manager');
  fireEvent.keyDown(manager, { key: 'Tab' });
  expect(changeTab).toHaveBeenCalledWith('encounters');
  fireEvent.keyDown(manager, { key: 'Escape' });
  expect(screen.queryByTestId('manager')).toBeNull();
});

/** Elements of the class of Obsidian's menu that are no open menu: Obsidian's own is a child of the page's body while it is open. */
const NO_OPEN_MENU: readonly (readonly [string, () => HTMLElement])[] = [
  ['hidden in a leaf not shown', () => document.body.createDiv({ cls: 'workspace-leaf', attr: { style: 'display: none' } }).createDiv({ cls: 'menu' })],
  ['inside a rendered note', () => document.body.createDiv({ cls: 'markdown-preview-view markdown-rendered' }).createDiv({ cls: 'menu' })],
];

it.each(NO_OPEN_MENU)('closes with the manager shortcut beside a menu class %s', (_, stand) => {
  setup();
  fireEvent.keyDown(document.body, { key: 'a' });
  stand();
  fireEvent.keyDown(screen.getByTestId('manager'), { key: 'a' });
  expect(screen.queryByTestId('manager')).toBeNull();
});

it.each(NO_OPEN_MENU)('takes Escape and Tab while an element of the class of Obsidian\'s menu stands %s', (_, stand) => {
  const { changeTab } = setup();
  fireEvent.keyDown(document.body, { key: 'a' });
  stand();
  const manager = screen.getByTestId('manager');
  fireEvent.keyDown(manager, { key: 'Tab' });
  expect(changeTab).toHaveBeenCalledWith('encounters');
  fireEvent.keyDown(manager, { key: 'Escape' });
  expect(screen.queryByTestId('manager')).toBeNull();
});

it('clears selected folders with Escape before it closes the manager', () => {
  setup({ selectedFolders: ['folder:atlas-vtt/collections/default/maps/Caves'] });
  fireEvent.keyDown(document.body, { key: 'a' });

  fireEvent.keyDown(screen.getByTestId('manager'), { key: 'Escape' });
  expect(screen.queryByTestId('manager')).not.toBeNull();
  fireEvent.keyDown(screen.getByTestId('manager'), { key: 'Escape' });

  expect(screen.queryByTestId('manager')).toBeNull();
});

it('brings focus into the grid with an arrow key from anywhere that does not use it', () => {
  setup();
  fireEvent.keyDown(document.body, { key: 'a' });
  const grid = document.createElement('div');
  grid.className = 'atlas-asset-grid-virtual';
  grid.innerHTML = '<div role="option" tabindex="-1">Goblin</div><div role="option" tabindex="0">Wolf</div>';
  screen.getByRole('textbox').parentElement!.append(grid);
  fireEvent.keyDown(screen.getByTestId('manager'), { key: 'ArrowDown' });
  expect(document.activeElement?.textContent).toBe('Wolf');

  // The search field keeps its arrows for its suggestions.
  const input = screen.getByRole('textbox');
  input.focus();
  fireEvent.keyDown(input, { key: 'ArrowDown' });
  expect(document.activeElement).toBe(input);
});

it('focuses the window, not its search, as it opens', () => {
  setup({ toolbar: '' });
  fireEvent.keyDown(document.body, { key: 'a' });
  expect(document.activeElement).toBe(screen.getByTestId('manager'));
});

it('stays open for a press on an Atlas notice and closes for a press on the map (#37)', () => {
  setup();
  fireEvent.keyDown(document.body, { key: 'a' });
  const notice = document.body.createDiv({ cls: 'atlas-toast-container' }).createEl('button', { text: 'Open folder' });
  fireEvent.pointerDown(notice);
  expect(screen.queryByTestId('manager')).not.toBeNull();
  fireEvent.pointerDown(document.body.createDiv({ cls: 'atlas-map' }));
  expect(screen.queryByTestId('manager')).toBeNull();
});
