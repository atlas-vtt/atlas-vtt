import type * as React from 'react';
import { useState, useEffect, useRef } from 'react';
import type { Folder, Tab, SortOption, SortOrder, SelectionEvent, TabSorts } from '../types';
import { NavigationHistory } from '../NavigationHistory';
import { applyClickSelection, resolveSelectAll } from '../utils/clickSelection';
import { clampSpawnCount } from '../utils/spawnCount';
import { FRESH_SORTS, resolveSortOption, sortGroupOf, sortOptionsFor } from '../utils/assetSort';
import { isTextEntryTarget } from '../../../../keyboard/textEntry';
import { movedFolderPathOf, type PathMove } from '../../../../services/renamedPaths';
import { useStableCallback } from '../../../../react/hooks/useStableCallback';
import { isAddingCardId } from '../utils/bookCards';

/** IDs currently rendered, in display order, so Shift-click can span them. */
export interface VisibleIds {
  assets: string[];
  folders: string[];
}

export interface SelectionState {
  selectedAssetIds: string[];
  selectedFolderIds: string[];
  selectedFolderId: string | null;
  selectedTagIds: string[];
  spawnCounts: Record<string, number>;
  navigationHistory: NavigationHistory;
  /** The chosen sort option as it applies to the active tab. */
  sortBy: SortOption;
  /** The sort options of the active tab. */
  sortOptions: readonly SortOption[];
  sortOrder: SortOrder;
  /** Every kept sort, the active tab's and the others', as the manager remembers them. */
  sorts: TabSorts;
  // Setters
  setSelectedAssetIds: React.Dispatch<React.SetStateAction<string[]>>;
  setSelectedFolderIds: React.Dispatch<React.SetStateAction<string[]>>;
  setSelectedFolderId: React.Dispatch<React.SetStateAction<string | null>>;
  setSelectedTagIds: React.Dispatch<React.SetStateAction<string[]>>;
  setSpawnCounts: React.Dispatch<React.SetStateAction<Record<string, number>>>;
  /** Sets the active tab's sort option. */
  setSortBy: (sortBy: SortOption) => void;
  /** Sets which way the active tab sorts. */
  setSortOrder: (sortOrder: SortOrder) => void;
  setSorts: React.Dispatch<React.SetStateAction<TabSorts>>;
  // Handlers
  handleAssetSelect: (assetId: string, event?: SelectionEvent, toggle?: boolean) => void;
  handleFolderSelect: (folderId: string | null) => void;
  handleFolderSelection: (folderId: string, event?: SelectionEvent) => void;
  handleFolderDoubleClick: (folderId: string) => void;
  handleNavigateBack: () => void;
  handleNavigateForward: () => void;
  handleNavigateToFolder: (folderId: string | null) => void;
  /**
   * Folders have another id now (renamed, or moved into another folder), each given by the id it had and the id it
   * has: Back, Forward and the open folder lead to them, and to the folders in them, where they are.
   */
  followFolderMoves: (moves: readonly PathMove[]) => void;
  /** A folder is gone: where it was open its parent is (null: the tab's top level), and Back and Forward no longer lead to it. */
  leaveDeletedFolder: (folderId: string, parentId: string | null) => void;
  handleTagSelect: (tagId: string) => void;
  handleClearSelection: () => void;
  /** Selects everything in view, or clears a selection that already holds it all: what Mod+A does. */
  handleSelectAll: () => void;
  /** Back at the root with nothing selected, as a new tab or collection starts. */
  resetForTab: () => void;
  /** Sets how many copies spawning the asset places; 1 clears the counter. */
  handleSpawnCountChange: (assetId: string, count: number) => void;
  getFolderPath: (folderId: string) => Folder[];
}

export function useSelectionHandlers(
  visibleIds: React.RefObject<VisibleIds>,
  folders: Folder[],
  activeTab: Tab,
  isOpen: boolean,
  /** An element of the asset manager: Mod+A is listened for in its document. */
  windowRef: React.RefObject<HTMLElement | null>,
): SelectionState {
  const [selectedAssetIds, setSelectedAssetIds] = useState<string[]>([]);
  const [selectedFolderIds, setSelectedFolderIds] = useState<string[]>([]);
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null);
  const [selectedTagIds, setSelectedTagIds] = useState<string[]>([]);
  const [spawnCounts, setSpawnCounts] = useState<Record<string, number>>({});
  const [sorts, setSorts] = useState<TabSorts>(FRESH_SORTS);
  const [navigationHistory] = useState(() => new NavigationHistory());

  // ── Handlers ──────────────────────────────────────────────────

  const assetAnchor = useRef<string | null>(null);
  const folderAnchor = useRef<string | null>(null);

  const handleAssetSelect = (assetId: string, event?: SelectionEvent, toggle = false): void => {
    if (isAddingCardId(assetId)) return;
    const next = applyClickSelection({
      selected: selectedAssetIds,
      orderedIds: visibleIds.current.assets,
      id: assetId,
      anchorId: assetAnchor.current,
      event,
      toggle,
    });
    assetAnchor.current = next.anchorId;
    setSelectedAssetIds(next.selected);
    if (next.alone) setSelectedFolderIds([]);
    setSpawnCounts((prev) =>
      Object.fromEntries(Object.entries(prev).filter(([id]) => next.selected.includes(id)))
    );
  };

  const handleFolderSelect = (folderId: string | null): void => {
    setSelectedFolderId(folderId);
    setSelectedAssetIds([]);
    setSelectedFolderIds([]);
  };

  const handleFolderSelection = (folderId: string, event?: SelectionEvent): void => {
    const next = applyClickSelection({
      selected: selectedFolderIds,
      orderedIds: visibleIds.current.folders,
      id: folderId,
      anchorId: folderAnchor.current,
      event,
    });
    folderAnchor.current = next.anchorId;
    setSelectedFolderIds(next.selected);
    if (next.alone) {
      setSelectedAssetIds([]);
      setSpawnCounts({});
    }
  };

  const handleNavigateToFolder = (folderId: string | null): void => {
    if (folderId !== selectedFolderId) {
      setSelectedFolderId(folderId);
      navigationHistory.push(folderId);
      setSelectedAssetIds([]);
      setSelectedFolderIds([]);
    }
  };

  const handleFolderDoubleClick = (folderId: string): void => {
    handleNavigateToFolder(folderId);
  };

  const handleNavigateBack = (): void => {
    const prev = navigationHistory.back();
    if (prev !== undefined) {
      setSelectedFolderId(prev);
      setSelectedAssetIds([]);
      setSelectedFolderIds([]);
    }
  };

  const handleNavigateForward = (): void => {
    const next = navigationHistory.forward();
    if (next !== undefined) {
      setSelectedFolderId(next);
      setSelectedAssetIds([]);
      setSelectedFolderIds([]);
    }
  };

  const followFolderMoves = (moves: readonly PathMove[]): void => {
    // A folder's id is its vault path behind a prefix, so the ids at and below a moved folder move as paths do.
    const moved = movedFolderPathOf(moves);
    navigationHistory.follow(moved);
    setSelectedFolderId((folderId) => moved(folderId) ?? folderId);
  };

  const leaveDeletedFolder = (folderId: string, parentId: string | null): void => {
    navigationHistory.leave(folderId, parentId);
    setSelectedFolderId((open) => (open === folderId ? parentId : open));
  };

  const handleTagSelect = (tagId: string): void => {
    setSelectedTagIds((prev) =>
      prev.includes(tagId) ? prev.filter((id) => id !== tagId) : [...prev, tagId]
    );
  };

  const resetForTab = (): void => {
    setSelectedAssetIds([]);
    setSelectedFolderIds([]);
    setSelectedFolderId(null);
    setSelectedTagIds([]);
    navigationHistory.clear();
    navigationHistory.push(null);
  };

  const handleClearSelection = (): void => {
    setSelectedAssetIds([]);
    setSelectedFolderIds([]);
    setSpawnCounts({});
  };

  const handleSpawnCountChange = (assetId: string, count: number): void => {
    setSpawnCounts((prev) => {
      const next = clampSpawnCount(count);
      if (next === 1) {
        const { [assetId]: _, ...rest } = prev;
        return rest;
      }
      return { ...prev, [assetId]: next };
    });
  };

  const getFolderPath = (folderId: string): Folder[] => {
    const path: Folder[] = [];
    let cur: string | null = folderId;
    let depth = 0;
    while (cur && depth < 10) {
      const f = folders.find((x) => x.id === cur);
      if (f) { path.unshift(f); cur = f.parentId || null; }
      else break;
      depth++;
    }
    return path;
  };

  const handleSelectAll = useStableCallback((): void => {
    const next = resolveSelectAll({ visible: visibleIds.current, selectedAssetIds, selectedFolderIds });
    setSelectedAssetIds(next.assets);
    setSelectedFolderIds(next.folders);
  });

  // ── Select-all shortcut ───────────────────────────────────────
  useEffect(() => {
    if (!isOpen) return;
    const handler = (event: KeyboardEvent): void => {
      if ((event.metaKey || event.ctrlKey) && event.key === 'a' && !isTextEntryTarget(event.target)) {
        event.preventDefault();
        handleSelectAll();
      }
    };
    const doc = windowRef.current?.doc ?? activeDocument;
    doc.addEventListener('keydown', handler);
    return () => doc.removeEventListener('keydown', handler);
  }, [isOpen, handleSelectAll]);

  const sortGroup = sortGroupOf(activeTab);
  const { sortOrder } = sorts[sortGroup];
  const sortBy = resolveSortOption(sorts[sortGroup].sortBy, activeTab);
  const sortOptions = sortOptionsFor(activeTab);
  const setSortBy = (chosen: SortOption): void => setSorts((all) => ({ ...all, [sortGroup]: { ...all[sortGroup], sortBy: chosen } }));
  const setSortOrder = (order: SortOrder): void => setSorts((all) => ({ ...all, [sortGroup]: { ...all[sortGroup], sortOrder: order } }));

  return {
    selectedAssetIds, selectedFolderIds, selectedFolderId, selectedTagIds,
    spawnCounts, navigationHistory, sortBy, sortOptions, sortOrder, sorts,
    setSelectedAssetIds, setSelectedFolderIds, setSelectedFolderId, setSelectedTagIds,
    setSpawnCounts, setSortBy, setSortOrder, setSorts,
    handleAssetSelect, handleFolderSelect, handleFolderSelection,
    handleFolderDoubleClick, handleNavigateBack, handleNavigateForward,
    handleNavigateToFolder, followFolderMoves, leaveDeletedFolder, handleTagSelect, handleClearSelection, handleSelectAll, resetForTab, handleSpawnCountChange,
    getFolderPath,
  };
}
