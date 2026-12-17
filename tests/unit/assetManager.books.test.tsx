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

vi.mock('../../src/app/react/ViewStoreContext', () => ({
  useOptionalAtlasStore: (_selector: unknown, fallback: unknown) => fallback,
}));
// The grid is measured in a browser; here the pane lists what it would show.
vi.mock('../../src/app/packages/components/asset-manager/components/Content', () => ({
  Content: ({ activeTab, assets }: { activeTab: Tab; assets: AnyAsset[] }) => (
    <ul aria-label={`Shown ${activeTab}`}>{assets.map((asset) => <li key={asset.id}>{asset.name}</li>)}</ul>
  ),
}));

function reader(): BookProvider & { add: ReturnType<typeof vi.fn> } {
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

function open(app: App, initialTab?: Tab): void {
  render(
    <AtlasUIContext.Provider value={{ app, view: null, pixiApp: null, renderer: null }}>
      <AssetManager isOpen onClose={() => undefined} {...(initialTab && { initialTab })} />
    </AtlasUIContext.Provider>,
  );
}

const createMenuItems = (): string[] => {
  fireEvent.click(screen.getByRole('button', { name: 'Create' }));
  return within(screen.getByRole('menu', { name: 'Create' })).getAllByRole('menuitem').map((item) => item.textContent ?? '');
};

beforeEach(() => bookProvider.clear());
afterEach(() => { cleanup(); bookProvider.clear(); });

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
    await takeBook(app, provider, { id: 'a1', name: 'Field Guide', collectionId: collection, coverPath: null, pdfPath: null, workedAt: null });
    await takeBook(app, provider, { id: 'b2', name: 'Atlas of Ruins', collectionId: collection, coverPath: null, pdfPath: null, workedAt: null });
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
    await takeBook(app, provider, { id: 'a1', name: 'Atlas of Ruins', collectionId: collection, coverPath: null, pdfPath: null, workedAt: 1_000 });
    await takeBook(app, provider, { id: 'b2', name: 'Field Guide', collectionId: collection, coverPath: null, pdfPath: null, workedAt: 2_000 });
    await takeBook(app, provider, { id: 'c3', name: 'Bestiary', collectionId: collection, coverPath: null, pdfPath: null, workedAt: 1_500 });
    open(app, 'books');
    const shown = (): string[] => within(screen.getByRole('list', { name: 'Shown books' })).queryAllByRole('listitem').map((item) => item.textContent ?? '');
    await waitFor(() => expect(shown()).toEqual(['Field Guide', 'Bestiary', 'Atlas of Ruins']));
  });
});
