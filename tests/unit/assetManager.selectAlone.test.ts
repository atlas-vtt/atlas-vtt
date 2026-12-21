// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { expect, it } from 'vitest';
import { useContextMenus } from '../../src/app/packages/components/asset-manager/hooks/useContextMenus';
import { useSelectionHandlers, type VisibleIds } from '../../src/app/packages/components/asset-manager/hooks/useSelectionHandlers';
import type { AnyAsset } from '../../src/app/packages/components/asset-manager/types';
import { createInMemoryApp } from '../mocks/inMemoryVault';

/**
 * The selection bar counts the selected cards and folders. A search hides the folders, so a folder
 * selected before it stays selected out of sight: picking a card alone must leave nothing else selected.
 */

const FOLDER = 'folder:atlas-vtt/collections/default/tokens/Beasts';
const mastiff = { id: 'mastiff', name: 'Mastiff', type: 'tokens', folderId: null, tags: [], modifiedAt: 0, imageUrl: '', imagePath: 'mastiff.webp' } as AnyAsset;
const anchor = { clientX: 0, clientY: 0 };
const ctrl = { ctrlKey: true, metaKey: false, shiftKey: false } as MouseEvent;

/** The Tokens tab with the Beasts folder selected, then a search that shows the Mastiff card alone. */
function searchedAfterSelectingAFolder() {
  const visible = { current: { assets: ['mastiff'], folders: [FOLDER] } as VisibleIds };
  const { app } = createInMemoryApp();
  const { result } = renderHook(() => {
    const sel = useSelectionHandlers(visible, [], 'tokens', true, { current: null });
    const menus = useContextMenus({
      data: { app, view: null, assets: [mastiff], folders: [], collections: [], availableTags: [] } as never,
      sel, crud: {} as never, tags: {} as never, statblock: {} as never,
      selectedCollection: 'default', activeTab: 'tokens', onClose: () => undefined, openCollection: () => undefined,
    });
    return { sel, menus };
  });
  act(() => result.current.sel.handleFolderSelection(FOLDER));
  visible.current = { assets: ['mastiff'], folders: [] };
  return result;
}

const selected = (sel: ReturnType<typeof useSelectionHandlers>): string[] => [...sel.selectedAssetIds, ...sel.selectedFolderIds];

it('selects a card alone when its menu is opened, leaving no folder the search hides selected', () => {
  const result = searchedAfterSelectingAFolder();

  act(() => result.current.menus.handleAssetContextMenu(mastiff, anchor));

  expect(selected(result.current.sel)).toEqual(['mastiff']);
});

it('selects a card alone on a plain click, leaving no folder the search hides selected', () => {
  const result = searchedAfterSelectingAFolder();

  act(() => result.current.sel.handleAssetSelect('mastiff'));

  expect(selected(result.current.sel)).toEqual(['mastiff']);
});

it('keeps the folder beside the card when the card is added with Ctrl', () => {
  const result = searchedAfterSelectingAFolder();

  act(() => result.current.sel.handleAssetSelect('mastiff', ctrl));

  expect(selected(result.current.sel)).toEqual(['mastiff', FOLDER]);
});

it('selects a folder alone on a plain click, leaving no card selected', () => {
  const result = searchedAfterSelectingAFolder();
  act(() => result.current.sel.handleAssetSelect('mastiff', ctrl));

  act(() => result.current.sel.handleFolderSelection(FOLDER));

  expect(selected(result.current.sel)).toEqual([FOLDER]);
});
