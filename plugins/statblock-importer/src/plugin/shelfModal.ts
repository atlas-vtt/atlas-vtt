import React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Modal, type App } from 'obsidian';
import type { Shelf } from '../shelf/Shelf';
import { PortalRoot } from '../ui/common/PortalRoot';
import { ShelfFind } from '../ui/shelf/ShelfFind';

/**
 * The search of all books with no book open: a small window of Obsidian's in the middle of the view, in the
 * importer's look, that holds the search and nothing else. Escape or a press beside it closes it, as any of
 * Obsidian's; a result opened closes it too.
 */
export class ShelfSearchModal extends Modal {
  private root: Root | null = null;

  constructor(app: App, private readonly shelf: Shelf) {
    super(app);
  }

  override onOpen(): void {
    this.modalEl.addClass('asi-importer', 'asi-shelf-modal');
    this.root = createRoot(this.contentEl);
    this.root.render(React.createElement(PortalRoot, { host: this.contentEl, children: React.createElement(ShelfFind, { shelf: this.shelf, onDone: () => this.close() }) }));
  }

  override onClose(): void {
    this.root?.unmount();
    this.root = null;
    this.contentEl.empty();
  }
}
