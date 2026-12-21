// @vitest-environment jsdom
import React from 'react';
import { App, Setting } from 'obsidian';
import { act, cleanup, render, renderHook, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BookProvider } from '../../../src/app/api/apiTypes';
import { bookProvider } from '../../../src/app/books/bookProvider';
import { OPTIONAL_MODULES } from '../../../src/app/modules/optionalModules';
import { useOfferedModule } from '../../../src/app/modules/useOfferedModule';
import { ModuleOffer } from '../../../src/app/packages/components/asset-manager/components/ModuleOffer';
import { TabSwitcher } from '../../../src/app/packages/components/asset-manager/components/TabSwitcher';
import { useBooksTab } from '../../../src/app/packages/components/asset-manager/hooks/useBooksTab';
import { AtlasUIContext } from '../../../src/app/react/root/AtlasUIContext';
import { SettingsService } from '../../../src/app/services/SettingsService';
import { optionalTabsSettingsSection } from '../../../src/app/settings/optionalTabsSettingsSection';
import { memoryPluginData } from '../../mocks/pluginData';

const BOOKS = OPTIONAL_MODULES.find((module) => module.tab === 'books')!;

const provider = (): BookProvider => ({
  id: 'reader', open: vi.fn(), add: vi.fn(), drop: vi.fn(), status: () => null,
  subscribe: () => () => undefined, forget: vi.fn(async () => undefined), collectionChanged: vi.fn(),
}) as never;

/** Obsidian's plugin registry with the companion `installed` or not, and `enabled` or not. */
function withPlugins(app: App, { installed, enabled }: { installed: boolean; enabled: boolean }): ReturnType<typeof vi.fn> {
  const enablePluginAndSave = vi.fn(async () => true);
  app.plugins = {
    plugins: {},
    enabledPlugins: new Set(enabled ? [BOOKS.pluginId] : []),
    manifests: installed ? { [BOOKS.pluginId]: { id: BOOKS.pluginId, name: 'Atlas VTT - Books', version: '1.0.0', minAppVersion: '1.0.0', author: '', description: '' } } : {},
    enablePluginAndSave,
  };
  return enablePluginAndSave;
}

async function atlas(stored: object | null = null): Promise<{ app: App; settings: SettingsService; wrapper: React.FC<{ children: React.ReactNode }> }> {
  const app = new App();
  const settings = new SettingsService(app, undefined, memoryPluginData(stored));
  await settings.initialize();
  const wrapper: React.FC<{ children: React.ReactNode }> = ({ children }) => (
    <AtlasUIContext.Provider value={{ app, view: null, pixiApp: null, renderer: null }}>{children}</AtlasUIContext.Provider>
  );
  return { app, settings, wrapper };
}

const booksTab = (): HTMLElement | null => screen.queryByRole('button', { name: /^Books/ });

beforeEach(() => bookProvider.clear());
afterEach(() => { cleanup(); document.body.innerHTML = ''; vi.restoreAllMocks(); });

describe('the Books tab', () => {
  it('is in the tab strip with a book provider and without one', async () => {
    const { wrapper } = await atlas();
    render(<TabSwitcher activeTab="tokens" onTabChange={() => undefined} assetCounts={null} />, { wrapper });
    expect(booksTab()).toBeTruthy();
    act(() => { bookProvider.set(provider()); });
    expect(booksTab()).toBeTruthy();
  });

  it('leaves the strip once hidden, provider or not, and comes back through its switch in the settings', async () => {
    const { settings, wrapper } = await atlas({ hiddenTabs: ['books'] });
    bookProvider.set(provider());
    render(<TabSwitcher activeTab="tokens" onTabChange={() => undefined} assetCounts={null} />, { wrapper });
    expect(booksTab()).toBeNull();

    const container = document.body.createDiv();
    const [row] = optionalTabsSettingsSection(settings).rows;
    row!.render(new Setting(container).setName(row!.name));
    const toggle = container.querySelector<HTMLElement>('.setting-item-control > div')!;
    expect(toggle.classList.contains('is-enabled')).toBe(false);
    act(() => toggle.click());
    expect(settings.get('hiddenTabs')).toEqual([]);
    expect(booksTab()).toBeTruthy();
  });

  it('gives way to Tokens once hidden, and not when the provider goes', async () => {
    const { settings, wrapper } = await atlas();
    const giveWay = vi.fn();
    const remove = bookProvider.set(provider());
    const { result } = renderHook(() => useBooksTab('books', vi.fn(), giveWay, 'Monsters'), { wrapper });
    act(() => remove());
    expect(result.current).toBeNull();
    expect(giveWay).not.toHaveBeenCalled();
    act(() => settings.set('hiddenTabs', ['books']));
    expect(giveWay).toHaveBeenLastCalledWith('tokens');
  });
});

describe("the Books tab's offer while Atlas VTT - Books does not serve it", () => {
  it('offers to get the plugin where it is not installed, on its page in Obsidian', async () => {
    const { app, wrapper } = await atlas();
    withPlugins(app, { installed: false, enabled: false });
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    render(<ModuleOffer app={app} module={BOOKS} />, { wrapper });
    act(() => screen.getByRole('button', { name: 'Get' }).click());
    expect(open).toHaveBeenCalledWith('obsidian://show-plugin?id=atlas-books');
  });

  it('offers to turn it on where it is installed but off', async () => {
    const { app, wrapper } = await atlas();
    const enable = withPlugins(app, { installed: true, enabled: false });
    render(<ModuleOffer app={app} module={BOOKS} />, { wrapper });
    act(() => screen.getByRole('button', { name: 'Turn on' }).click());
    expect(enable).toHaveBeenCalledWith(BOOKS.pluginId);
  });

  it('offers neither while it is on and starting', async () => {
    const { app, wrapper } = await atlas();
    withPlugins(app, { installed: true, enabled: true });
    render(<ModuleOffer app={app} module={BOOKS} />, { wrapper });
    expect(screen.queryByRole('button', { name: /^(Get|Turn on)$/ })).toBeNull();
    expect(screen.getByRole('heading', { name: 'Atlas VTT - Books' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Hide' })).toBeTruthy();
  });

  it('hides the tab, which uninstalls nothing', async () => {
    const { app, settings, wrapper } = await atlas();
    const enable = withPlugins(app, { installed: true, enabled: false });
    render(<ModuleOffer app={app} module={BOOKS} />, { wrapper });
    act(() => screen.getByRole('button', { name: 'Hide' }).click());
    expect(settings.get('hiddenTabs')).toEqual(['books']);
    expect(app.plugins?.manifests?.[BOOKS.pluginId]).toBeDefined();
    expect(enable).not.toHaveBeenCalled();
  });

  it('detects the renamed legacy atlas-statblock-importer plugin when disabled or starting and enables its installed id', async () => {
    const legacyId = 'atlas-statblock-importer';
    const { app, wrapper } = await atlas();
    const enablePluginAndSave = vi.fn(async () => true);
    app.plugins = {
      plugins: {},
      enabledPlugins: new Set(),
      manifests: { [legacyId]: { id: legacyId, name: 'Atlas VTT - Books', version: '1.0.0', minAppVersion: '1.0.0', author: '', description: '' } },
      enablePluginAndSave,
    };

    const { rerender } = render(<ModuleOffer app={app} module={BOOKS} />, { wrapper });
    expect(screen.queryByRole('button', { name: 'Get' })).toBeNull();
    act(() => screen.getByRole('button', { name: 'Turn on' }).click());
    expect(enablePluginAndSave).toHaveBeenCalledWith(legacyId);

    app.plugins.enabledPlugins.add(legacyId);
    rerender(<ModuleOffer app={app} module={BOOKS} />);
    expect(screen.queryByRole('button', { name: /^(Get|Turn on)$/ })).toBeNull();
  });

  it('stands in the tab until the provider registers, and goes as it does', async () => {
    const { app } = await atlas();
    withPlugins(app, { installed: true, enabled: true });
    const { result } = renderHook(() => useOfferedModule('books'));
    expect(result.current).toBe(BOOKS);
    act(() => { bookProvider.set(provider()); });
    expect(result.current).toBeNull();
    expect(renderHook(() => useOfferedModule('tokens')).result.current).toBeNull();
  });
});
