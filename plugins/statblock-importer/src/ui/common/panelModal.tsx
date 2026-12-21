import React, { createContext, useContext, useSyncExternalStore } from 'react';
import type { PanelHandle } from '../../panels/LayerPanel';

/** Outside a book's panel, in an Obsidian modal, the importer's dialogs are modal. */
const PanelModal = createContext(true);

/** Tells the page's dialogs whether its panel is a modal layer, as that changes. */
export function PanelModalProvider({ panel, children }: { panel: Pick<PanelHandle, 'modal' | 'onModal'>; children: React.ReactNode }): React.JSX.Element {
  const modal = useSyncExternalStore(panel.onModal, () => panel.modal);
  return <PanelModal.Provider value={modal}>{children}</PanelModal.Provider>;
}

/**
 * Whether a dialog of the page is modal to the whole document: only while its panel is. A floating panel leaves the map
 * usable, and a stashed panel or one behind another tab is hidden, so a dialog in it holds no more than its page.
 */
export function usePanelModal(): boolean {
  return useContext(PanelModal);
}
