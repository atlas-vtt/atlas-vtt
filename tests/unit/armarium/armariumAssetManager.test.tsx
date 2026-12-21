// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import AssetManager from '../../../src/app/packages/components/asset-manager/AssetManager';
import { ArmariumHosts } from '../../../src/app/armarium/armariumHosts';
import { ArmariumInstaller, type StatusListener } from '../../../src/app/armarium/ArmariumInstaller';
import type { ExternalImport } from '../../../src/app/services/collectionBundle/externalImport';
import { AtlasUIContext } from '../../../src/app/react/root/AtlasUIContext';
import { SettingsService } from '../../../src/app/services/SettingsService';

const app = vi.hoisted(() => ({ workspace: { on: () => ({}), offref: () => {} }, keymap: { pushScope: () => {}, popScope: () => {} } }));
const reviews = vi.hoisted((): ExternalImport[] => []);
/** Another export or import runs: an outside bundle waits for it. */
const busy = vi.hoisted(() => ({ value: false }));

vi.mock('../../../src/app/ui/notice', () => ({ showNotice: vi.fn(() => ({ hide: vi.fn() })) }));
/** Tabs whose assets are still loading. */
const loadingTabs = vi.hoisted(() => new Set<string>());

vi.mock('../../../src/app/packages/components/asset-manager/hooks/useAssetData', () => ({
  useAssetData: (tab: string) => ({
    shownFolderOf: (folderId: string | null) => folderId,
    folders: [], collections: [], availableTags: [], assets: [], assetsLoading: loadingTabs.has(tab), assetCounts: null, app,
  }),
}));
// The transfer as far as the review: an outside bundle starts it, and the review stands until the GM answers.
vi.mock('../../../src/app/packages/components/asset-manager/hooks/useAssetCrud', async () => {
  const { useState } = await import('react');
  return {
    useAssetCrud: () => {
      const [transfer, setTransfer] = useState<{ step: string } | null>(null);
      return {
        transfer,
        startExternalImport: (pending: ExternalImport): boolean => {
          if (busy.value) return false;
          reviews.push(pending);
          setTransfer({ step: 'import-review' });
          return true;
        },
      };
    },
  };
});
vi.mock('../../../src/app/packages/components/asset-manager/hooks/useTagsAndCollections', () => ({ useTagsAndCollections: () => ({}) }));
vi.mock('../../../src/app/packages/components/asset-manager/hooks/useContextMenus', () => ({ useContextMenus: () => ({}) }));
vi.mock('../../../src/app/packages/components/asset-manager/hooks/useStatblockLink', () => ({ useStatblockLink: () => ({}) }));
vi.mock('../../../src/app/packages/components/asset-manager/hooks/useRememberedPlace', () => ({
  useRememberedPlace: () => ({ scrollTopOf: () => 0, setScrollTop: () => {} }),
}));
vi.mock('../../../src/app/packages/components/asset-manager/hooks/useAssetManagerEffects', () => ({ useAssetManagerEffects: () => {} }));
vi.mock('../../../src/app/packages/components/asset-manager/components/Content', () => ({
  Content: ({ activeTab, loading }: { activeTab: string; loading: boolean }) => <p data-tab={activeTab} data-loading={loading}>Library</p>,
}));
vi.mock('../../../src/app/packages/components/asset-manager/components/ModalLayer', () => ({
  ModalLayer: ({ crud }: { crud: { transfer: { step: string } | null } }) => (crud.transfer ? <div role="dialog" aria-label="Import review" /> : null),
}));
vi.mock('../../../src/app/packages/components/asset-manager/components/Sidebar', () => ({
  Sidebar: ({ onSelectTag, storeTags }: { onSelectTag: (id: string) => void; storeTags?: { onToggle: (id: string) => void } }) => (
    storeTags
      ? <button type="button" onClick={() => storeTags.onToggle('forest')}>store forest</button>
      : <button type="button" onClick={() => onSelectTag('forest')}>forest</button>
  ),
}));
vi.mock('../../../src/app/packages/components/asset-manager/components/Header', () => ({
  Header: ({ onTabChange, armarium, onShowArmarium }: { onTabChange: (tab: string) => void; armarium?: { onBack: () => void; onReload: () => void }; onShowArmarium: () => void }) => (
    <div>
      <button type="button" onClick={() => onTabChange('maps')}>Maps</button>
      <button type="button" onClick={() => onTabChange('books')}>Books</button>
      <button type="button" aria-current={armarium ? 'page' : undefined} onClick={onShowArmarium}>Armarium</button>
      {armarium && <button type="button" onClick={armarium.onBack}>Back to the library</button>}
      {armarium && <button type="button" onClick={armarium.onReload}>Reload</button>}
    </div>
  ),
}));

const FRAME = 'The Armarium, Atlas\' library of collections';
const storeFrame = (): HTMLIFrameElement | null => screen.queryByLabelText(FRAME, { selector: 'iframe' }) as HTMLIFrameElement | null;
/** Whether the store is shown: its frame is kept, hidden and inert, once the library is shown again. */
const storeShown = (): boolean => {
  const pane = storeFrame()?.closest('.atlas-armarium-pane');
  return pane !== null && pane !== undefined && !pane.classList.contains('is-hidden') && !pane.hasAttribute('inert');
};
let statusListener: StatusListener | null = null;

function pendingImport(): ExternalImport {
  return { data: new Blob(['bundle']), onReview: vi.fn(), onSettled: vi.fn() };
}

beforeEach(() => {
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => true });
  const installer = ArmariumInstaller.open(app as unknown as App, { review: vi.fn(), fetchList: async () => [], installed: async () => [], musicWalked: async () => false });
  vi.spyOn(installer, 'installedItems').mockResolvedValue([]);
  const onStatus = installer.onStatus.bind(installer);
  vi.spyOn(installer, 'onStatus').mockImplementation((listener) => {
    statusListener = listener;
    return onStatus(listener);
  });
});

afterEach(() => {
  cleanup();
  ArmariumInstaller.release(app as unknown as App);
  reviews.length = 0;
  loadingTabs.clear();
  busy.value = false;
  statusListener = null;
  Reflect.deleteProperty(window.navigator, 'onLine');
  vi.restoreAllMocks();
});

describe('the Armarium in the asset manager', () => {
  it('opens on the library, and on the store when the Armarium was asked for', () => {
    const { rerender } = render(<AssetManager isOpen onClose={vi.fn()} />);
    expect(screen.getByText('Library')).toBeTruthy();
    expect(storeFrame()).toBeNull();

    rerender(<AssetManager isOpen={false} onClose={vi.fn()} />);
    rerender(<AssetManager isOpen onClose={vi.fn()} armariumRequest={1} />);
    expect(storeFrame()?.getAttribute('src')).toBe('https://atlas-vtt.dev/armarium');
    expect(screen.queryByText('Library')).toBeNull();
    expect(screen.getByRole('button', { name: 'Armarium' }).getAttribute('aria-current')).toBe('page');
  });

  it('is a place of the sidebar, left for the library by a tab or Back, which keeps the store\'s page as it was', () => {
    render(<AssetManager isOpen onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Armarium' }));
    const frame = storeFrame();
    for (const leave of ['Maps', 'Back to the library']) {
      expect(storeShown()).toBe(true);
      fireEvent.click(screen.getByRole('button', { name: leave }));
      expect(storeShown()).toBe(false);
      expect(screen.getByText('Library')).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Armarium' }));
      expect(storeFrame()).toBe(frame);
    }
  });

  it('stays over the library until it shows the tab the store was left for, never the tab it held before', () => {
    const { rerender } = render(<AssetManager isOpen onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Armarium' }));
    loadingTabs.add('maps');
    fireEvent.click(screen.getByRole('button', { name: 'Maps' }));
    expect(storeFrame()!.closest('.atlas-armarium-pane')!.classList.contains('is-hidden')).toBe(false);
    expect(screen.getByText('Library').closest('.atlas-asset-manager-library')!.hasAttribute('inert')).toBe(true);

    loadingTabs.delete('maps');
    rerender(<AssetManager isOpen onClose={vi.fn()} />);
    expect(storeFrame()!.closest('.atlas-armarium-pane')!.classList.contains('is-hidden')).toBe(true);
    const library = screen.getByText('Library');
    expect(library.dataset.tab).toBe('maps');
    expect(library.closest('.atlas-asset-manager-library')!.hasAttribute('inert')).toBe(false);
  });

  it('leaves for the outline of a tab whose assets take long to load', () => {
    vi.useFakeTimers();
    try {
      render(<AssetManager isOpen onClose={vi.fn()} />);
      fireEvent.click(screen.getByRole('button', { name: 'Armarium' }));
      act(() => { vi.advanceTimersByTime(200); });
      loadingTabs.add('maps');
      fireEvent.click(screen.getByRole('button', { name: 'Maps' }));
      expect(storeFrame()!.closest('.atlas-armarium-pane')!.classList.contains('is-hidden')).toBe(false);
      act(() => { vi.advanceTimersByTime(120); });
      expect(storeFrame()!.closest('.atlas-armarium-pane')!.classList.contains('is-hidden')).toBe(true);
      const library = screen.getByText('Library');
      expect(library.dataset.tab).toBe('maps');
      expect(library.dataset.loading).toBe('true');
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps the library under the store while the store fades in over it, and lets it go after', () => {
    vi.useFakeTimers();
    try {
      render(<AssetManager isOpen onClose={vi.fn()} />);
      fireEvent.click(screen.getByRole('button', { name: 'Armarium' }));
      expect(screen.getByText('Library').closest('.atlas-asset-manager-library')!.hasAttribute('inert')).toBe(true);
      act(() => { vi.advanceTimersByTime(200); });
      expect(screen.queryByText('Library')).toBeNull();
      expect(storeShown()).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('gives the sidebar the store\'s tags while it is shown: a tag press goes to the page and the store stays', () => {
    render(<AssetManager isOpen onClose={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'forest' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Armarium' }));
    const post = vi.spyOn(storeFrame()!.contentWindow!, 'postMessage').mockImplementation(() => undefined);
    fireEvent.click(screen.getByRole('button', { name: 'store forest' }));
    expect(post).toHaveBeenCalledWith({ type: 'atlas-armarium:toggle-tag', format: 1, tag: 'forest' }, 'https://atlas-vtt.dev');
    expect(storeFrame()).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Back to the library' }));
    expect(screen.getByRole('button', { name: 'forest' })).toBeTruthy();
  });

  it('stays shown when the GM hides the Books tab it was opened from, the library giving way to Tokens under it', async () => {
    const settings = new SettingsService(app as unknown as App);
    await settings.initialize();
    render(
      <AtlasUIContext.Provider value={{ app: app as unknown as App, view: null, pixiApp: null, renderer: null }}>
        <AssetManager isOpen onClose={vi.fn()} />
      </AtlasUIContext.Provider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Books' }));
    fireEvent.click(screen.getByRole('button', { name: 'Armarium' }));
    act(() => settings.set('hiddenTabs', ['books']));
    expect(storeShown()).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Back to the library' }));
    expect(screen.getByText('Library').dataset.tab).toBe('tokens');
    settings.set('hiddenTabs', []);
  });

  it('shows the store again when asked while open', () => {
    const { rerender } = render(<AssetManager isOpen onClose={vi.fn()} armariumRequest={1} />);
    fireEvent.click(screen.getByRole('button', { name: 'Maps' }));
    expect(storeShown()).toBe(false);
    rerender(<AssetManager isOpen onClose={vi.fn()} armariumRequest={2} />);
    expect(storeShown()).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Maps' }));
    act(() => ArmariumHosts.forApp(app as unknown as App).current()!.show());
    expect(storeShown()).toBe(true);
  });

  it('keeps the store\'s page while an install from it is reviewed, and tells it how the install stands', async () => {
    render(<AssetManager isOpen onClose={vi.fn()} armariumRequest={1} />);
    const frame = storeFrame()!;
    const post = vi.spyOn(frame.contentWindow!, 'postMessage').mockImplementation(() => undefined);
    const pending = pendingImport();

    act(() => ArmariumHosts.forApp(app as unknown as App).current()!.review(pending));
    expect(reviews).toEqual([pending]);
    expect(screen.getByRole('dialog', { name: 'Import review' })).toBeTruthy();
    expect(storeFrame()).toBe(frame);

    act(() => statusListener!({ uid: 'da0b742f-d1fc-4f2a-9b0f-300d7e45538e', version: 5 }, 'reviewing'));
    expect(post).toHaveBeenCalledWith(
      { type: 'atlas-armarium:status', format: 1, uid: 'da0b742f-d1fc-4f2a-9b0f-300d7e45538e', version: 5, state: 'reviewing' },
      'https://atlas-vtt.dev',
    );
    expect(pending.onSettled).not.toHaveBeenCalled();
  });

  it('cancels an install whose review had not started when the window closed', () => {
    const { rerender } = render(<AssetManager isOpen onClose={vi.fn()} armariumRequest={1} />);
    busy.value = true;
    const waiting = pendingImport();
    act(() => ArmariumHosts.forApp(app as unknown as App).current()!.review(waiting));
    expect(reviews).toEqual([]);
    expect(waiting.onSettled).not.toHaveBeenCalled();

    rerender(<AssetManager isOpen={false} onClose={vi.fn()} />);
    expect(waiting.onSettled).toHaveBeenCalledWith({ kind: 'cancelled' });
    expect(ArmariumHosts.forApp(app as unknown as App).current()).toBeNull();

    busy.value = false;
    rerender(<AssetManager isOpen onClose={vi.fn()} />);
    expect(reviews).toEqual([]);
  });

  it('takes the store out as the window starts to close, while the window is still leaving', () => {
    const { rerender } = render(<AssetManager isOpen onClose={vi.fn()} armariumRequest={1} />);
    expect(storeFrame()).not.toBeNull();
    rerender(<AssetManager isOpen={false} onClose={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Back to the library' })).toBeTruthy();
    expect(storeFrame()).toBeNull();
  });

  it('loads the page anew from Reload', () => {
    render(<AssetManager isOpen onClose={vi.fn()} armariumRequest={1} />);
    const frame = storeFrame();
    fireEvent.click(screen.getByRole('button', { name: 'Reload' }));
    expect(storeFrame()).not.toBe(frame);
    expect(screen.getByText('Loading the Armarium')).toBeTruthy();
  });
});
