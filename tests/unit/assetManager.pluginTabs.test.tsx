// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { MotionGlobalConfig } from 'framer-motion';
import AssetManager from '../../src/app/packages/components/asset-manager/AssetManager';
import { TooltipProvider } from '../../src/app/packages/components/primitives/tooltip';
import { createAtlasApi } from '../../src/app/api/atlasApi';
import { assetManagerTabs } from '../../src/app/api/extensionPoints';
import type { Tab } from '../../src/app/packages/components/asset-manager/types';

// The asset manager keeps its place per app (`AssetManagerMemory`), in the vault's local storage: a new app per test.
interface KeyScope { keys: Array<{ modifiers: string[]; key: string; func: () => unknown }> }
function vaultApp(): { keymap: { scopes: KeyScope[] } } {
  const storage = new Map<string, unknown>();
  const scopes: KeyScope[] = [];
  const listeners = new Set<{ name: string; callback: () => void }>();
  return {
    workspace: {
      on: (name: string, callback: () => void) => { const ref = { name, callback }; listeners.add(ref); return ref; },
      offref: (ref: { name: string; callback: () => void }) => { listeners.delete(ref); },
      trigger: (name: string) => { for (const each of [...listeners]) if (each.name === name) each.callback(); },
    },
    keymap: { scopes, pushScope: (scope: KeyScope) => scopes.push(scope), popScope: (scope: KeyScope) => scopes.splice(scopes.indexOf(scope), 1) },
    loadLocalStorage: (key: string) => storage.get(key) ?? null,
    saveLocalStorage: (key: string, value: unknown) => storage.set(key, value),
  };
}
const vault = { app: vaultApp() };

vi.mock('../../src/app/packages/components/asset-manager/hooks/useAssetData', () => ({
  useAssetData: () => ({
    shownFolderOf: (folderId: string | null) => folderId,
    folders: [], collections: [], availableTags: [], assets: [], assetsLoading: false, assetCounts: null, app: vault.app,
  }),
}));
vi.mock('../../src/app/packages/components/asset-manager/hooks/useAssetCrud', () => ({ useAssetCrud: () => ({}) }));
vi.mock('../../src/app/packages/components/asset-manager/hooks/useAssetManagerEffects', () => ({ useAssetManagerEffects: () => {} }));
vi.mock('../../src/app/packages/components/asset-manager/components/Sidebar', () => ({ Sidebar: () => null }));
vi.mock('../../src/app/packages/components/asset-manager/components/ModalLayer', () => ({ ModalLayer: () => null }));
vi.mock('../../src/app/packages/components/asset-manager/components/Content', () => ({
  Content: ({ activeTab }: { activeTab: Tab }) => <ul aria-label={activeTab} />,
}));

const api = createAtlasApi({} as never, () => null, '1.0.0');

/** A plugin's tab that records what the asset manager does with it. */
function bookTab(id = 'some-plugin:books', mount?: (host: HTMLElement) => void): { remove: () => void; mounted: HTMLElement[]; tornDown: number } {
  const seen = { mounted: [] as HTMLElement[], tornDown: 0 };
  const remove = api.assetManager.addTab({
    id,
    label: 'Books',
    icon: 'library',
    mount: (host) => {
      if (mount) mount(host);
      host.createEl('p', { text: 'The shelf' });
      seen.mounted.push(host);
      return () => { seen.tornDown += 1; };
    },
  });
  return Object.assign(seen, { remove });
}

function open(props: Partial<React.ComponentProps<typeof AssetManager>> = {}): { rerender: (next: Partial<React.ComponentProps<typeof AssetManager>>) => void } {
  const element = (next: Partial<React.ComponentProps<typeof AssetManager>>): React.ReactElement => (
    <TooltipProvider><AssetManager isOpen onClose={() => {}} {...next} /></TooltipProvider>
  );
  const { rerender } = render(element(props));
  return { rerender: (next) => rerender(element(next)) };
}

/** Presses Cmd/Ctrl with `key` in the manager's key scope; false when the scope has no such key. */
function pressMod(key: string): boolean {
  const handler = vault.app.keymap.scopes.at(-1)?.keys.find((each) => each.key === key && each.modifiers.includes('Mod'));
  if (!handler) return false;
  act(() => { handler.func(); });
  return true;
}

const booksButton = (): HTMLElement => screen.getByRole('button', { name: /^Books/ });
const shelf = (): HTMLElement | null => screen.queryByText('The shelf');

beforeAll(() => { MotionGlobalConfig.skipAnimations = true; });
afterAll(() => { MotionGlobalConfig.skipAnimations = false; });
afterEach(() => {
  cleanup();
  assetManagerTabs.clear();
  vault.app = vaultApp();
});

describe('a tab another plugin adds to the asset manager', () => {
  it('stands after Party, mounts when chosen and is torn down when another tab is chosen or it is removed', () => {
    const tab = bookTab();
    open();
    const names = [...document.querySelectorAll('.atlas-asset-manager-tabs .atlas-tab-label')].map((label) => label.textContent);
    expect(names.slice(-2)).toEqual(['Players', 'Books']);
    expect(tab.mounted).toHaveLength(0);

    fireEvent.click(booksButton());
    expect(shelf()).not.toBeNull();
    expect(booksButton().getAttribute('aria-current')).toBe('page');
    expect(screen.queryByRole('list', { name: 'tokens' })).toBeNull();
    expect(screen.queryByRole('searchbox')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /^Maps/ }));
    expect(tab.tornDown).toBe(1);
    expect(shelf()).toBeNull();
    expect(screen.getByRole('list', { name: 'maps' })).toBeTruthy();

    fireEvent.click(booksButton());
    expect(tab.mounted).toHaveLength(2);
    act(() => tab.remove());
    expect(tab.tornDown).toBe(2);
    expect(screen.queryByRole('button', { name: /^Books/ })).toBeNull();
  });

  it('is the strip\'s sixth place for Cmd/Ctrl and its number', () => {
    bookTab();
    open();
    expect(booksButton().getAttribute('aria-keyshortcuts')).toMatch(/\+6$/);
    expect(pressMod('6')).toBe(true);
    expect(shelf()).not.toBeNull();
    expect(pressMod('2')).toBe(true);
    expect(screen.getByRole('list', { name: 'maps' })).toBeTruthy();
  });

  it('gives way to the store, and shows again when the store is left', () => {
    const tab = bookTab();
    open();
    fireEvent.click(booksButton());
    fireEvent.click(screen.getByRole('button', { name: 'Armarium' }));
    expect(shelf()).toBeNull();
    expect(tab.tornDown).toBe(1);
    expect(screen.getByRole('button', { name: 'Armarium' }).getAttribute('aria-current')).toBe('page');

    fireEvent.click(screen.getByRole('button', { name: 'Back to the library' }));
    expect(shelf()).not.toBeNull();
  });

  it('falls back to Atlas\'s tab when its plugin takes it back while it shows', () => {
    const tab = bookTab();
    open();
    fireEvent.click(booksButton());
    act(() => tab.remove());
    expect(shelf()).toBeNull();
    expect(screen.getByRole('list', { name: 'tokens' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Tokens/ }).getAttribute('aria-current')).toBe('page');
  });

  it('is torn down when the window closes, and shows again when it reopens', async () => {
    const tab = bookTab();
    const { rerender } = open();
    fireEvent.click(booksButton());
    rerender({ isOpen: false });
    await waitFor(() => expect(tab.tornDown).toBe(1));
    rerender({ isOpen: true });
    expect(tab.mounted).toHaveLength(2);
    expect(shelf()).not.toBeNull();
  });

  it('opens on Atlas\'s tab when the remembered tab\'s plugin is not loaded, and on that tab once it is', async () => {
    const first = bookTab();
    const { rerender } = open();
    fireEvent.click(booksButton());
    rerender({ isOpen: false });
    await waitFor(() => expect(first.tornDown).toBe(1));
    act(() => first.remove());

    rerender({ isOpen: true });
    expect(shelf()).toBeNull();
    expect(screen.getByRole('list', { name: 'tokens' })).toBeTruthy();

    let again = { mounted: [] as HTMLElement[] };
    act(() => { again = bookTab(); });
    expect(again.mounted).toHaveLength(1);
    expect(shelf()).not.toBeNull();
  });

  it('is absent from a window opened to choose a map, even as the remembered tab', async () => {
    const remembered = bookTab();
    const { rerender } = open();
    fireEvent.click(booksButton());
    rerender({ isOpen: false });
    await waitFor(() => expect(remembered.tornDown).toBe(1));
    cleanup();

    open({ pick: { title: 'Choose a map for the new level', onPick: () => {} } });
    expect(screen.queryByRole('button', { name: /^Books/ })).toBeNull();
    expect(pressMod('6')).toBe(false);
    expect(remembered.mounted).toHaveLength(1);
    expect(screen.getByRole('list', { name: 'maps' })).toBeTruthy();
  });

  it('says so quietly when its mount throws, and the window goes on working', () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    bookTab('broken:tab', () => { throw new Error('no shelf'); });
    open();
    fireEvent.click(booksButton());
    expect(screen.getByRole('alert').textContent).toContain('Couldn\'t show Books');
    expect(errors).toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /^Scenes/ }));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('list', { name: 'scenes' })).toBeTruthy();
    errors.mockRestore();
  });

  it('adds no second tab with an id already shown, and nothing that is no tab', () => {
    bookTab();
    api.assetManager.addTab({ id: 'some-plugin:books', label: 'Other', icon: 'x', mount: () => () => {} });
    api.assetManager.addTab({ id: '', label: 'Nameless', icon: 'x', mount: () => () => {} });
    api.assetManager.addTab(null as never);
    expect(assetManagerTabs.list().map((tab) => tab.label)).toEqual(['Books']);
  });

  it('opens on the tab asked for: a plugin\'s over the remembered place, Atlas\'s by its own id, where it was left for an id no tab has', () => {
    bookTab();
    const opened = vi.fn();
    const running = createAtlasApi({} as never, () => vault.app as never, '1.0.0', { openAssetManager: opened, openStartPage: () => Promise.resolve(null) });
    running.assetManager.open('some-plugin:books');
    running.assetManager.open('maps');
    running.assetManager.open('other-plugin:gone');
    running.assetManager.open();
    expect(opened.mock.calls).toEqual([[undefined, 'some-plugin:books'], ['maps'], [], []]);

    open({ initialPluginTab: 'some-plugin:books' });
    expect(shelf()).not.toBeNull();
    expect(booksButton().getAttribute('aria-current')).toBe('page');
  });

  it('closes when another plugin asks, and not once it closed', () => {
    const onClose = vi.fn();
    const running = createAtlasApi({} as never, () => vault.app as never, '1.0.0');
    const { rerender } = open({ onClose });
    running.assetManager.close();
    expect(onClose).toHaveBeenCalledTimes(1);
    rerender({ onClose, isOpen: false });
    running.assetManager.close();
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
