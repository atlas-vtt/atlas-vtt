import { useEffect } from 'react';
import type { SelectionState } from './useSelectionHandlers';

type SetIds = SelectionState['setSelectedAssetIds'];

/** Takes out of `selected` the ids `shown` does not hold, once `settled`, whenever either changes. */
function useShownOnly(shown: readonly { id: string }[], settled: boolean, selected: readonly string[], setSelected: SetIds): void {
  useEffect(() => {
    if (!settled) return;
    const ids = new Set(shown.map((item) => item.id));
    if (selected.every((id) => ids.has(id))) return;
    setSelected((current) => current.filter((id) => ids.has(id)));
  }, [shown, settled, selected, setSelected]);
}

/**
 * The selection holds only what the list shows: when a search, tags, creature filters or another place narrow it,
 * or whoever writes the selection names what it does not show, the cards and folders out of sight leave it, so the
 * bar counts what is marked and Delete, Move and Tag never reach a card out of sight. Nothing leaves a list that is
 * not `settled` (its place still loading, the creature filters still reading statblocks): a card not read yet is not
 * hidden.
 */
export function useSelectionFollowsShown(
  assets: readonly { id: string }[],
  folders: readonly { id: string }[],
  settled: { assets: boolean; folders: boolean },
  sel: Pick<SelectionState, 'selectedAssetIds' | 'selectedFolderIds' | 'setSelectedAssetIds' | 'setSelectedFolderIds'>,
): void {
  useShownOnly(assets, settled.assets, sel.selectedAssetIds, sel.setSelectedAssetIds);
  useShownOnly(folders, settled.folders, sel.selectedFolderIds, sel.setSelectedFolderIds);
}
