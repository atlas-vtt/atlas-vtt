// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import AssetManager from '../../src/app/packages/components/asset-manager/AssetManager';
import type { AnyAsset, Tab } from '../../src/app/packages/components/asset-manager/types';
import type { BookProvider } from '../../src/app/api/apiTypes';
import { bookProvider } from '../../src/app/books/bookProvider';
import { setTagsOfBooks, takeBook } from '../../src/app/books/libraryBooks';
import { AssetService } from '../../src/app/services/AssetService';
import { AtlasUIContext } from '../../src/app/react/root/AtlasUIContext';
import { createAtlasApi } from '../../src/app/api/atlasApi';
import { createInMemoryApp } from '../mocks/inMemoryVault';
import { BOOKS_FILE } from '../../src/app/books/booksFile';
import { BookStore } from '../../src/app/books/BookStore';
import { AssetManagerMemory } from '../../src/app/packages/components/asset-manager/assetManagerMemory';
import { SettingsService } from '../../src/app/services/SettingsService';
import { memoryPluginData } from '../mocks/pluginData';

vi.mock('../../src/app/react/ViewStoreContext', () => ({
  useOptionalAtlasStore: (_selector: unknown, fallback: unknown) => fallback,
}));
// The grid is measured in a browser; here the pane lists what it would show.
const rendered = vi.hoisted(() => ({ tabs: [] as string[] }));
vi.mock('../../src/app/packages/components/asset-manager/components/Content', () => ({
  Content: ({ activeTab, assets }: { activeTab: Tab; assets: AnyAsset[] }) => {
    rendered.tabs.push(activeTab);
    return <ul aria-label={`Shown ${activeTab}`}>{assets.map((asset) => <li key={asset.id}>{asset.name}</li>)}</ul>;
  },
}));

function reader(): BookProvider & { [K in 'add' | 'drop']: ReturnType<typeof vi.fn> } {
  return {
    id: 'reader', open: vi.fn(), add: vi.fn(), drop: vi.fn(),
    status: (id: string) => ({ line: id === 'a1' ? '12 statblocks' : 'Reading 40 %', progress: id === 'a1' ? null : 0.4 }),
    subscribe: () => () => undefined, forget: vi.fn(async () => undefined), collectionChanged: vi.fn(),
  } as never;
}

async function library(): Promise<{ app: App; collection: string }> {
  AssetService.resetInstance();
  const { app } = createInMemoryApp();
  const assets = AssetService.getInstance(app);
  await assets.initialize();
  const collection = assets.getDefaultCollectionId();
  await assets.createTag(collection, 'books', 'Bestiary');
  await assets.createTag(collection, 'tokens', 'Class');
  return { app, collection };
}

function open(app: App, initialTab?: Tab, armariumRequest = 0): void {
  render(
    <AtlasUIContext.Provider value={{ app, view: null, pixiApp: null, renderer: null }}>
      <AssetManager isOpen onClose={() => undefined} armariumRequest={armariumRequest} {...(initialTab && { initialTab })} />
    </AtlasUIContext.Provider>,
  );
}

async function hideBooks(app: App): Promise<void> {
  await new SettingsService(app, undefined, memoryPluginData({ hiddenTabs: ['books'] })).initialize();
}

const createMenuItems = (): string[] => {
  fireEvent.click(screen.getByRole('button', { name: 'Create' }));
  return within(screen.getByRole('menu', { name: 'Create' })).getAllByRole('menuitem').map((item) => item.textContent ?? '');
};

beforeEach(() => { bookProvider.clear(); rendered.tabs = []; });
afterEach(() => { cleanup(); bookProvider.clear(); vi.restoreAllMocks(); });

describe('the Create menu', () => {
  it('offers Import PDF book only while a provider is registered, which then asks for the selected collection\'s PDF on the Books tab', async () => {
    const { app, collection } = await library();
    open(app);
    expect(createMenuItems()).not.toContain('Import PDF book…');
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));

    const provider = reader();
    act(() => { bookProvider.set(provider); });
    expect(createMenuItems()).toContain('Import PDF book…');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Import PDF book…' }));
    expect(provider.add).toHaveBeenCalledWith(collection);
    await waitFor(() => expect(screen.getByRole('list', { name: 'Shown books' })).toBeTruthy());
  });
});

describe('assetManager.close', () => {
  it('closes the open manager, which would lie over what the plugin shows next: a book the importer just added', async () => {
    const { app } = await library();
    const listeners = new Map<string, Set<() => void>>();
    Object.assign(app.workspace, {
      on: (name: string, listener: () => void) => { listeners.set(name, (listeners.get(name) ?? new Set()).add(listener)); return { name, listener }; },
      offref: (ref: { name: string; listener: () => void }) => listeners.get(ref.name)?.delete(ref.listener),
      trigger: (name: string) => { for (const listener of [...(listeners.get(name) ?? [])]) listener(); },
    });
    const onClose = vi.fn();
    render(
      <AtlasUIContext.Provider value={{ app, view: null, pixiApp: null, renderer: null }}>
        <AssetManager isOpen onClose={onClose} initialTab="books" />
      </AtlasUIContext.Provider>,
    );
    act(() => createAtlasApi(app, () => app, '1.0.0').assetManager.close());
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('books on their tab', () => {
  it('are found by Atlas\'s search and by their own tags, never by token tags', async () => {
    const { app, collection } = await library();
    const provider = reader();
    bookProvider.set(provider);
    await takeBook(app, provider, { id: 'a1', name: 'Field Guide', collectionId: collection, coverPath: null, pdfPath: null, workedAt: null }, () => true);
    await takeBook(app, provider, { id: 'b2', name: 'Atlas of Ruins', collectionId: collection, coverPath: null, pdfPath: null, workedAt: null }, () => true);
    open(app, 'books');
    const shown = (): string[] => within(screen.getByRole('list', { name: 'Shown books' })).queryAllByRole('listitem').map((item) => item.textContent ?? '');
    await waitFor(() => expect(shown().sort()).toEqual(['Atlas of Ruins', 'Field Guide']));

    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'ruins' } });
    await waitFor(() => expect(shown()).toEqual(['Atlas of Ruins']));
    fireEvent.change(screen.getByRole('combobox'), { target: { value: '' } });
    await waitFor(() => expect(shown()).toHaveLength(2));

    await act(() => setTagsOfBooks(app, [{ id: 'a1', tags: ['Bestiary'] }]));
    fireEvent.click(await screen.findByRole('button', { name: /^Bestiary/ }));
    expect(screen.queryByRole('button', { name: /^Class/ })).toBeNull();
    await waitFor(() => expect(shown()).toEqual(['Field Guide']));
  });

  it('come latest worked on first in a manager opened for the first time', async () => {
    const { app, collection } = await library();
    const provider = reader();
    bookProvider.set(provider);
    await takeBook(app, provider, { id: 'a1', name: 'Atlas of Ruins', collectionId: collection, coverPath: null, pdfPath: null, workedAt: 1_000 }, () => true);
    await takeBook(app, provider, { id: 'b2', name: 'Field Guide', collectionId: collection, coverPath: null, pdfPath: null, workedAt: 2_000 }, () => true);
    await takeBook(app, provider, { id: 'c3', name: 'Bestiary', collectionId: collection, coverPath: null, pdfPath: null, workedAt: 1_500 }, () => true);
    open(app, 'books');
    const shown = (): string[] => within(screen.getByRole('list', { name: 'Shown books' })).queryAllByRole('listitem').map((item) => item.textContent ?? '');
    await waitFor(() => expect(shown()).toEqual(['Field Guide', 'Bestiary', 'Atlas of Ruins']));
  });
});

describe('without a book provider', () => {
  const remember = (app: App, collection: string, tab: Tab, search: string): void => AssetManagerMemory.forApp(app).setPlace({
    mapCollection: null, collection, tab, folderId: null, search, tagIds: [], sortBy: 'name', sortOrder: 'asc',
    bookSort: { sortBy: 'date', sortOrder: 'desc' }, collapsedSections: { folders: false, assets: false },
  });

  it('reads nothing of books and places none when the manager opens', async () => {
    const { app } = await library();
    const forApp = vi.spyOn(BookStore, 'forApp');
    open(app);
    await waitFor(() => expect(screen.getByRole('list', { name: 'Shown tokens' })).toBeTruthy());
    await act(() => new Promise((settle) => setTimeout(settle, 20)));

    const adapter = vi.mocked(app.vault.adapter);
    const touched = [...adapter.exists.mock.calls, ...adapter.read.mock.calls].map(([path]) => path).filter((path) => path.startsWith(BOOKS_FILE));
    expect(touched).toEqual([]);
    expect(forApp).not.toHaveBeenCalled();
  });

  it('opens on a remembered Books tab, which stays in the strip', async () => {
    const { app, collection } = await library();
    remember(app, collection, 'books', '');
    open(app);
    await waitFor(() => expect(screen.getByRole('list', { name: 'Shown books' })).toBeTruthy());
  });

  it('opens where it was left for a remembered Books tab the GM hid, without its search and never showing Books', async () => {
    const { app, collection } = await library();
    await hideBooks(app);
    remember(app, collection, 'books', 'ruins');
    open(app);
    await waitFor(() => expect(screen.getByRole('list', { name: 'Shown tokens' })).toBeTruthy());
    expect(screen.getByRole('combobox')).toHaveProperty('value', '');
    expect(rendered.tabs).not.toContain('books');
  });

  it('opens where it was left when asked for a Books tab the GM hid', async () => {
    const { app, collection } = await library();
    await hideBooks(app);
    remember(app, collection, 'maps', '');
    open(app, 'books');
    await waitFor(() => expect(screen.getByRole('list', { name: 'Shown maps' })).toBeTruthy());
    expect(rendered.tabs).not.toContain('books');
  });
});

describe('a PDF dropped on the Books tab', () => {
  function dropPdf(target: Element): void {
    const event = new Event('drop', { bubbles: true, cancelable: true, composed: true });
    const pdf = new File(['%PDF'], 'Guide.pdf', { type: 'application/pdf' });
    Object.defineProperty(event, 'dataTransfer', { value: { files: [pdf], items: [{ kind: 'file', type: pdf.type }] } });
    target.dispatchEvent(event);
  }

  it('goes to the provider, and nowhere while a dialog of the manager stands over the tab', async () => {
    const { app, collection } = await library();
    const provider = reader();
    bookProvider.set(provider);
    open(app, 'books');
    const tab = await screen.findByRole('list', { name: 'Shown books' });
    dropPdf(tab);
    expect(provider.drop).toHaveBeenCalledWith(expect.any(File), collection);

    fireEvent.click(screen.getByRole('button', { name: 'Manage' }));
    await screen.findByText('Manage tags and collections');
    dropPdf(tab);
    expect(provider.drop).toHaveBeenCalledTimes(1);
  });

  it('goes nowhere while the Armarium shows over it', async () => {
    const { app } = await library();
    const provider = reader();
    bookProvider.set(provider);
    open(app, 'books', 1);
    await waitFor(() => expect(document.querySelector('.atlas-asset-manager-container')).toBeTruthy());
    dropPdf(document.querySelector('.atlas-asset-manager-container')!);
    expect(provider.drop).not.toHaveBeenCalled();
  });
});
