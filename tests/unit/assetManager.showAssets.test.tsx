// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import type { AnyAsset, Tab } from '../../src/app/packages/components/asset-manager/types';
import { AssetService } from '../../src/app/services/AssetService';
import { GlobalAssetManagerService } from '../../src/app/services/GlobalAssetManagerService';
import { createAtlasApi } from '../../src/app/api/atlasApi';
import type { AtlasApi } from '../../src/app/api/apiTypes';
import { createInMemoryApp } from '../mocks/inMemoryVault';

vi.mock('../../src/app/react/ViewStoreContext', () => ({
  useOptionalAtlasStore: (_selector: unknown, fallback: unknown) => fallback,
}));
// The grid is measured in a browser; here the pane lists what it would show, the selected cards marked.
vi.mock('../../src/app/packages/components/asset-manager/components/Content', () => ({
  Content: ({ activeTab, collection, assets, selectedAssetIds }: { activeTab: Tab; collection: string; assets: AnyAsset[]; selectedAssetIds: string[] }) => (
    <ul aria-label={`Shown ${activeTab} of ${collection}`}>
      {assets.map((asset) => <li key={asset.id} aria-selected={selectedAssetIds.includes(asset.id)}>{asset.name}</li>)}
    </ul>
  ),
}));
// Workers and canvases do not exist in jsdom; the conversion itself is covered by the image pipeline's tests.
vi.mock('../../src/app/packages/components/asset-manager/token-creator/tokenImages', () => ({
  convertTokenArt: async () => ({ image: new Blob(['art']), thumbnail: new Blob(['thumbnail']), preview: null }),
}));

/** The first bytes of a 2×3 PNG: enough for Atlas to read its header. */
function png(): ArrayBuffer {
  const bytes = new Uint8Array(33);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 2, 0, 0, 0, 3]);
  return bytes.buffer;
}

let manager: GlobalAssetManagerService | null = null;

/** The library with a book's tokens in a collection of their own, and the API over the asset manager Atlas opens. */
async function library(): Promise<{ api: AtlasApi; app: App; book: string; ids: { warden: string; hag: string } }> {
  AssetService.resetInstance();
  const { app } = createInMemoryApp();
  const assets = AssetService.getInstance(app);
  await assets.initialize();
  const book = (await assets.createCollection('Wardens Guide')).id;
  const opened = new GlobalAssetManagerService(app);
  manager = opened;
  const api = createAtlasApi(app, () => app, '1.0.0', { openAssetManager: (tab, show) => opened.open(tab, show), openStartPage: () => Promise.resolve(null) });
  const made = async (collectionId: string, name: string): Promise<string> => (await api.libraryTokens.create({ collectionId, name, image: png() })).id;
  const ids = { warden: await made(book, 'Marsh Warden'), hag: await made(book, 'Bog Hag') };
  await made(book, 'Scout');
  await made(assets.getDefaultCollectionId(), 'Goblin');
  return { api, app, book, ids };
}

const selected = (list: HTMLElement): string[] => [...list.querySelectorAll('[aria-selected="true"]')].map((item) => item.textContent ?? '');
const shownNames = (list: HTMLElement): string[] => [...list.querySelectorAll('li')].map((item) => item.textContent ?? '').sort();

beforeEach(() => { manager = null; });
afterEach(async () => {
  if (manager) {
    // Commit `isOpen = false` in its own act so Framer Motion starts its exit animation before we wait for unmount.
    act(() => { manager?.close(); });
    await waitFor(() => expect(document.querySelector('.atlas-global-asset-manager-container')).toBeNull(), { timeout: 5000 });
    // Drain passive unmount effects queued on React's scheduler before jsdom tears down `window`.
    await act(async () => {
      await new Promise((resolve) => setImmediate(resolve));
    });
  }
  cleanup();
  document.body.replaceChildren();
});

describe('assetManager.open with assets to show', { timeout: 20_000 }, () => {
  it('opens on the tab in the collection that holds them, with them selected, and ignores ids it does not know', async () => {
    const { api, book, ids } = await library();
    act(() => { api.assetManager.open('tokens', { ids: [ids.warden, 'no such token', ids.hag] }); });

    // A whole manager switching collection: slow on a busy machine.
    const list = await screen.findByRole('list', { name: `Shown tokens of ${book}` }, { timeout: 8000 });
    await waitFor(() => expect(selected(list).sort()).toEqual(['Bog Hag', 'Marsh Warden']), { timeout: 8000 });
    expect(shownNames(list)).toEqual(['Bog Hag', 'Marsh Warden', 'Scout']);
  });

  it('opens with the text in its search field', async () => {
    const { api, book } = await library();
    act(() => { api.assetManager.open('tokens', { search: 'Hag' }); });

    await waitFor(() => expect(screen.getByRole<HTMLInputElement>('combobox').value).toBe('Hag'), { timeout: 8000 });
    void book;
  });

  it('opens the tab as before when it knows none of the ids', async () => {
    const { api } = await library();
    act(() => { api.assetManager.open('tokens', { ids: ['no such token'] }); });

    const list = await screen.findByRole('list', { name: /^Shown tokens of / }, { timeout: 8000 });
    expect(list.getAttribute('aria-label')).not.toContain('wardens-guide');
    expect(selected(list)).toEqual([]);
  });
});
