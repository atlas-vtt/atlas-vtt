import { useEffect } from 'react';
import type { ViewState } from '../types/viewState';
import { useAtlasStore } from './ViewStoreContext';

/** The view's element carries it while Atlas shows something over the whole view; the overlay host beside it reads it. */
export const VIEW_COVERED = 'data-atlas-covered';

type Covering = Pick<ViewState, 'isDMScreenOpen' | 'isCommandPaletteOpen' | 'isAssetManagerOpen' | 'isHotkeyHelpOpen' | 'isGridSettingsOpen' | 'isGridAlignmentOpen' | 'dungeonGenerator'>;

/**
 * Whether Atlas shows something over the whole view: a plugin's overlay then lies under it (`main.scss`). A map that
 * loads is not one: a plugin's panel the GM reads in stays above the loading screen of each scene switched to.
 */
export function coversView(state: Covering): boolean {
  return state.isDMScreenOpen || state.isCommandPaletteOpen || state.isAssetManagerOpen || state.isHotkeyHelpOpen
    || state.isGridSettingsOpen || state.isGridAlignmentOpen || state.dungeonGenerator !== null;
}

/** Marks `root`, the view's element, while its store says Atlas covers the view. */
export function useViewCover(root: HTMLElement | null): void {
  const covered = useAtlasStore(coversView);
  useEffect(() => {
    if (!root) return undefined;
    root.toggleAttribute(VIEW_COVERED, covered);
    return () => root.removeAttribute(VIEW_COVERED);
  }, [root, covered]);
}
