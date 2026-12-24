import { Scope } from 'obsidian';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { PortalRoot } from '../ui/common/PortalRoot';
import { scopeWhileFocused } from '../ui/common/scopeWhileFocused';
import { listenScanKeys, ScanKeys } from '../ui/read/scanKeys';
import { ScreenBook, type ScreenImporter } from '../ui/screen/ScreenBook';
import type { BookRests } from './bookRests';

/** The classes the importer gives a box of Atlas's while a book is shown in it, so its stylesheet reaches the book. */
const HOST_CLASSES = ['asi-importer', 'asi-screen-host'];

/**
 * The books shown in boxes of Atlas's DM screen (`BookProvider.show`): one reader per box, its keys heard in the box,
 * taken away by the function `show` returns, by another `show` in the same box, or as the importer goes. The book counts
 * as opened the first time it is shown while the importer runs, and stays warm for the next showing (`BookRests`); the
 * zoom it was left at is kept for that showing too.
 */
export class BookScreens {
  private readonly shown = new Map<HTMLElement, () => void>();
  private readonly zooms = new Map<string, number | null>();

  constructor(private readonly importer: ScreenImporter, private readonly rests: Pick<BookRests, 'hold' | 'keepWarm'>) {}

  show(sha256: string, host: HTMLElement): () => void {
    this.shown.get(host)?.();
    if (!this.zooms.has(sha256)) {
      this.zooms.set(sha256, null);
      if (this.importer.library.getSnapshot().books.some((book) => book.sha256 === sha256)) this.importer.library.worked(sha256);
    }
    const release = this.rests.hold(sha256);
    this.rests.keepWarm(sha256);
    host.classList.add(...HOST_CLASSES);
    const keys = new ScanKeys();
    const root = createRoot(host);
    const book = React.createElement(ScreenBook, {
      sha256,
      importer: this.importer,
      keys,
      width: host.clientWidth,
      zoom: this.zooms.get(sha256) ?? null,
      onZoom: (zoom: number) => this.zooms.set(sha256, zoom),
    });
    root.render(React.createElement(PortalRoot, { host, children: book }));
    const stopKeys = listenScanKeys(host, keys);
    // Obsidian asks its key scopes before any listener of the page and binds Ctrl/Cmd+F itself: the book's search key
    // sits in a scope of its own, pushed while focus is in the box.
    const find = new Scope(this.importer.app.scope);
    find.register(['Mod'], 'f', () => !keys.find());
    const focused = scopeWhileFocused(this.importer.app, host, find);
    let removed = false;
    const remove = (): void => {
      if (removed) return;
      removed = true;
      root.unmount();
      stopKeys();
      focused.stop();
      keys.clear();
      host.replaceChildren();
      host.classList.remove(...HOST_CLASSES);
      release();
      if (this.shown.get(host) === remove) this.shown.delete(host);
    };
    this.shown.set(host, remove);
    return remove;
  }

  /** The importer goes: every book it shows in Atlas's boxes goes with it. */
  closeAll(): void {
    for (const remove of [...this.shown.values()]) remove();
  }
}
