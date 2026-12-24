import React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { PortalRoot } from '../ui/common/PortalRoot';
import { LibraryFindIn, type LibraryFindParts } from '../ui/shelf/LibraryFindIn';

/** The classes the importer gives a box of Atlas's while it shows a search in it, so its stylesheet reaches the search. */
const HOST_CLASSES = ['asi-importer', 'asi-library-find-host'];

/**
 * The searches of the books' text in boxes of Atlas's Books tab (`BookProvider.search`): one search per box, shown
 * anew in the same box as the query or the collection changes, so what it found stays while the next is looked up;
 * taken away by the function `search` returns, or as the importer goes.
 */
export class LibrarySearches {
  private readonly shown = new Map<HTMLElement, { readonly root: Root; readonly remove: () => void }>();

  constructor(private readonly parts: LibraryFindParts) {}

  search(query: string, collectionId: string, host: HTMLElement): () => void {
    const shown = this.shown.get(host) ?? this.mount(host);
    const search = React.createElement(LibraryFindIn, { parts: this.parts, query, collectionId });
    shown.root.render(React.createElement(PortalRoot, { host, children: search }));
    return shown.remove;
  }

  /** The importer goes: every search it shows in Atlas's boxes goes with it. */
  closeAll(): void {
    for (const { remove } of [...this.shown.values()]) remove();
  }

  private mount(host: HTMLElement): { readonly root: Root; readonly remove: () => void } {
    host.classList.add(...HOST_CLASSES);
    const root = createRoot(host);
    let removed = false;
    const remove = (): void => {
      if (removed) return;
      removed = true;
      root.unmount();
      host.replaceChildren();
      host.classList.remove(...HOST_CLASSES);
      this.shown.delete(host);
    };
    const shown = { root, remove };
    this.shown.set(host, shown);
    return shown;
  }
}
