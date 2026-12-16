import { useEffect } from 'react';
import type * as React from 'react';

type SetIds = React.Dispatch<React.SetStateAction<string[]>>;

/** `shown` as a selection update: the ids it no longer holds leave, and an unchanged selection stays the same list. */
const keepShown = (shown: readonly { id: string }[]) => (selected: string[]): string[] => {
  const ids = new Set(shown.map((item) => item.id));
  const kept = selected.filter((id) => ids.has(id));
  return kept.length === selected.length ? selected : kept;
};

/**
 * The selection holds only what the list shows: when a search, tags, creature filters or another place narrow it,
 * the cards and folders it no longer shows leave the selection, so the bar counts what is marked and Delete, Move
 * and Tag never reach a card out of sight. Nothing leaves while the list is not `settled` (its place still loading,
 * the creature filters still reading statblocks): a card not read yet is not hidden.
 */
export function useSelectionFollowsShown(
  assets: readonly { id: string }[],
  folders: readonly { id: string }[],
  settled: boolean,
  setSelectedAssetIds: SetIds,
  setSelectedFolderIds: SetIds,
): void {
  useEffect(() => {
    if (!settled) return;
    setSelectedAssetIds(keepShown(assets));
    setSelectedFolderIds(keepShown(folders));
  }, [assets, folders, settled, setSelectedAssetIds, setSelectedFolderIds]);
}
