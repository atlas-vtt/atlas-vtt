import type { Modal } from 'obsidian';
import { inMainWindow } from './mainWindow';

/**
 * Atlas's asset manager lies over the workspace above Obsidian's modals. A modal the importer opens from its Books tab
 * (choosing a PDF there while the tab stays open) takes the importer's scope and a layer above the asset manager
 * (`_dialog.scss`).
 */
export function overAtlas(modal: Modal): void {
  modal.containerEl.addClass('asi-importer', 'asi-over-atlas');
}

/**
 * Opens a modal of the importer, as every one of them opens: in the GM's main window, whichever window Obsidian counts
 * active (`inMainWindow`), never on the players' screen; above Atlas's asset manager where it is asked for from there.
 */
export function openModal(modal: Modal, aboveAtlas = false): void {
  if (aboveAtlas) overAtlas(modal);
  inMainWindow(() => modal.open());
}
