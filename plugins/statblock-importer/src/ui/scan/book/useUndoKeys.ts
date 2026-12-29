import type React from 'react';
import { useEffect } from 'react';
import { usePageCount } from '../../panel/PanelContext';
import { shownPages } from '../../read/pageView';
import type { ScanKeys } from '../../read/scanKeys';
import { useExtraction } from '../useExtraction';
import type { ViewerAction, ViewerState } from './viewerState';

/**
 * Ctrl/Cmd+Z and Ctrl/Cmd+Shift+Z go back and forward through what the user did to the book (`BookHistory`). The strip
 * shows the statblock it was done to, and the view turns to its page where that is not in view. With nothing left the key is still the book's: what lies
 * under its panel, a map, is not taken back instead.
 */
export function useUndoKeys(viewer: ViewerState, dispatch: React.Dispatch<ViewerAction>, keys: ScanKeys): void {
  const { history } = useExtraction();
  const pageCount = usePageCount();
  useEffect(() => keys.useChanges((direction) => {
    const step = direction < 0 ? history.undo() : history.redo();
    if (!step) return;
    const { place } = step;
    if (place && !shownPages(viewer, pageCount).includes(place.page)) dispatch({ type: 'goto', page: place.page, pageCount });
    dispatch({ type: 'boxed', id: place?.statblockId ?? viewer.shown });
  }), [keys, history, viewer, pageCount, dispatch]);
}
