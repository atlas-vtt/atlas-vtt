// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CreatureIndex } from '../../src/app/creatures/CreatureIndex';
import type { AssetData } from '../../src/app/packages/components/asset-manager/hooks/useAssetData';
import { useContextMenus } from '../../src/app/packages/components/asset-manager/hooks/useContextMenus';
import { useDisplayedContent } from '../../src/app/packages/components/asset-manager/hooks/useDisplayedContent';
import { useRevealMoved } from '../../src/app/packages/components/asset-manager/hooks/useRevealMoved';
import { useSelectionHandlers, type VisibleIds } from '../../src/app/packages/components/asset-manager/hooks/useSelectionHandlers';
import type { AnyAsset, Folder } from '../../src/app/packages/components/asset-manager/types';
import { formatServiceAsset } from '../../src/app/packages/components/asset-manager/utils/assetFormatters';
import { AssetService } from '../../src/app/services/AssetService';
import { createInMemoryApp, type InMemoryApp } from '../mocks/inMemoryVault';

vi.mock('../../src/app/ui/confirmDialog', () => ({ confirmAction: vi.fn(async () => true) }));
vi.mock('../../src/app/packages/components/asset-manager/utils/leavingFocus', () => ({
  planLeavingFocus: () => ({ restore: () => undefined, afterLeaving: () => undefined }),
}));

/**
 * The selection bar counts the selected cards and folders, and Delete, Move and Tag act on the
 * selected cards. A search, tags or filters that narrow the list take out of the selection what
 * they hide, so nothing out of sight is counted or acted on.
 */

const NOTE = 'Bestiary/Mastiff.md';
const FOLDER: Folder = { id: 'folder:atlas-vtt/collections/default/tokens/Beasts', name: 'Beasts', type: 'tokens', parentId: null, path: 'Beasts' };
/** The lists the manager's data holds keep their identity between renders, as `useAssetData` keeps them. */
const FOLDERS = [FOLDER];
const NONE: never[] = [];
const ctrl = { ctrlKey: true, metaKey: false, shiftKey: false } as MouseEvent;

let vault: InMemoryApp;
let service: AssetService;
let cards: AnyAsset[];

beforeEach(async () => {
  vault = createInMemoryApp();
  AssetService.resetInstance();
  service = AssetService.getInstance(vault.app);
  await service.initialize();
  cards = [];
  for (const name of ['Wolf', 'Mastiff', 'Bat']) {
    const token = await service.addTokenAsset({ name, imagePath: `atlas-vtt/assets/${name}.webp`, collection: AssetService.defaultCollectionId(), tags: [] });
    cards.push(formatServiceAsset(token, null, vault.app));
  }
});
afterEach(() => CreatureIndex.release(vault.app));

const card = (name: string): AnyAsset => cards.find((asset) => asset.name === name)!;

interface Shown { search: string; loading: boolean; assets: AnyAsset[] }

/**
 * The Tokens tab of the asset manager, with the Beasts folder at its top level, as the list shows `search` of `assets`,
 * its hooks called in the manager's order.
 */
function manager(assets: AnyAsset[] = cards) {
  const visibleIds = { current: { assets: [], folders: [] } as VisibleIds };
  return renderHook(({ search, loading, assets: listed }: Shown) => {
    const data = {
      app: vault.app, view: null, assetService: service, assets: listed, folders: FOLDERS, collections: NONE, availableTags: NONE,
      assetsLoading: loading, assetsFailed: false, tagsLoading: false,
      setAssets: () => undefined, loadAssetsForActiveTab: async () => undefined,
    } as unknown as AssetData;
    const sel = useSelectionHandlers(visibleIds, FOLDERS, 'tokens', true, { current: null });
    useDisplayedContent({ isOpen: true, activeTab: 'tokens', selectedCollection: AssetService.defaultCollectionId(), search, setSearch: () => undefined, data, sel, visibleIds });
    const reveal = useRevealMoved({ selectedCollection: AssetService.defaultCollectionId(), changeCollection: () => undefined, assets: listed, assetsLoading: loading, sel });
    const menus = useContextMenus({
      data, sel, crud: {} as never, tags: {} as never, statblock: {} as never,
      selectedCollection: AssetService.defaultCollectionId(), activeTab: 'tokens', onClose: () => undefined, openCollection: () => undefined,
    });
    return { sel, menus, reveal };
  }, { initialProps: { search: '', loading: false, assets } });
}

type Manager = ReturnType<typeof manager>;
const selected = ({ result }: Manager): string[] => [...result.current.sel.selectedAssetIds, ...result.current.sel.selectedFolderIds];
const search = (view: Manager, words: string, assets = cards): void => view.rerender({ search: words, loading: false, assets });

it('takes a folder a search hides out of the selection, so ticking the card it shows selects one', () => {
  const view = manager();
  act(() => view.result.current.sel.handleFolderSelection(FOLDER.id));

  search(view, 'Mastiff');
  expect(selected(view)).toEqual([]);
  act(() => view.result.current.sel.handleAssetSelect(card('Mastiff').id, undefined, true));

  expect(selected(view)).toEqual([card('Mastiff').id]);
});

it('takes a card a search hides out of the selection, so adding the card it shows with Ctrl selects one', () => {
  const view = manager();
  act(() => view.result.current.sel.handleAssetSelect(card('Wolf').id));

  search(view, 'Mastiff');
  act(() => view.result.current.sel.handleAssetSelect(card('Mastiff').id, ctrl));

  expect(selected(view)).toEqual([card('Mastiff').id]);
});

it('deletes after a narrowing search only the cards it shows', async () => {
  const view = manager();
  act(() => view.result.current.sel.handleAssetSelect(card('Wolf').id));
  act(() => view.result.current.sel.handleAssetSelect(card('Mastiff').id, ctrl));
  search(view, 'Mastiff');

  await act(async () => view.result.current.menus.handleAssetDelete(card('Mastiff')));

  await waitFor(async () => expect(await service.getAssetById(card('Mastiff').id)).toBeNull());
  expect(await service.getAssetById(card('Wolf').id)).not.toBeNull();
});

it('keeps the selection while the list loads and when the load brings more cards', () => {
  const view = manager(cards.slice(0, 2));
  act(() => view.result.current.sel.handleAssetSelect(card('Wolf').id));

  view.rerender({ search: '', loading: true, assets: [] });
  expect(selected(view)).toEqual([card('Wolf').id]);
  view.rerender({ search: '', loading: false, assets: cards });

  expect(selected(view)).toEqual([card('Wolf').id]);
});

it('takes what a search hides out of the selection while a statblock is still being read, when no creature filter is on', () => {
  vault.files.set(NOTE, '```statblock\nname: Mastiff\n```');
  vi.spyOn(vault.app.vault, 'cachedRead').mockReturnValue(new Promise<string>(() => undefined));
  const linked = cards.map((asset) => (asset.name === 'Mastiff' ? { ...asset, statblockPath: NOTE } : asset));
  const view = manager(linked);
  act(() => view.result.current.sel.handleFolderSelection(FOLDER.id));
  act(() => view.result.current.sel.handleAssetSelect(card('Wolf').id, ctrl));

  search(view, 'Mastiff', linked);
  act(() => view.result.current.sel.handleAssetSelect(card('Mastiff').id, ctrl));

  expect(selected(view)).toEqual([card('Mastiff').id]);
});

it('takes out of the selection a moved card the notice\'s button selects where a search hides it', () => {
  const view = manager();
  search(view, 'Bat');

  act(() => view.result.current.reveal.inFolder(null, [card('Wolf').id]));

  expect(selected(view)).toEqual([]);
});
