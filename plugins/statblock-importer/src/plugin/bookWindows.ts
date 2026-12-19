import React from 'react';
import { createRoot } from 'react-dom/client';
import { Platform, type App, type Plugin } from 'obsidian';
import type { PanelEnd } from '../panels/LayerPanel';
import { windowHandle } from '../panels/windowHandle';
import { WindowButtons } from '../panels/WindowButtons';
import { PortalRoot } from '../ui/common/PortalRoot';
import type { BookOverlay, BookWindowsLink } from './BookOverlay';
import { BOOK_WINDOW_VIEW, BookWindowView, type BookWindowHost } from './BookWindowView';

/** A new book's window, in CSS pixels: room for two pages and the bars above them. */
const WINDOW_SIZE = { width: 1280, height: 860 };

/** What the books' windows reach of the importer. */
export interface WindowParts {
  readonly overlay: Pick<BookOverlay, 'mountWindow' | 'show' | 'close' | 'titleOf' | 'moved'>;
  /** The books the library holds, and whether it has read them all yet. */
  readonly library: {
    getSnapshot(): { readonly loaded: boolean; readonly books: readonly { readonly sha256: string }[] };
    subscribe(listener: () => void): () => void;
  };
}

/**
 * The books in windows of their own, one window per book, for a second screen: the book's page in the window as over
 * the whole Atlas view, the same session, its place, layout, highlights and notes the book's own. A book is in one
 * place at a time: moved into its window its panel closes, and brought back its window closes. Obsidian keeps the
 * windows in its layout; at start each shows its book once the library knows it, and one whose book is gone closes.
 */
export class BookWindows implements BookWindowsLink, BookWindowHost {
  private readonly views = new Map<string, BookWindowView>();
  private readonly shown = new Map<BookWindowView, (end: PanelEnd) => void>();

  constructor(private readonly app: App, private readonly parts: WindowParts) {}

  /** Obsidian has windows of their own only on the desktop. */
  available(): boolean {
    return Platform.isDesktopApp;
  }

  has(sha256: string): boolean {
    return this.views.has(sha256);
  }

  focus(sha256: string): void {
    const view = this.views.get(sha256);
    if (view) void this.app.workspace.revealLeaf(view.leaf);
  }

  /** Moves the book into its window: its panel closes, its window opens, or comes to the front where it has one. */
  open(sha256: string): void {
    if (this.views.has(sha256)) {
      this.focus(sha256);
      return;
    }
    this.parts.overlay.close(sha256);
    const leaf = this.app.workspace.openPopoutLeaf({ size: WINDOW_SIZE });
    void leaf.setViewState({ type: BOOK_WINDOW_VIEW, active: true, state: { sha256 } });
  }

  close(sha256: string): void {
    this.views.get(sha256)?.leaf.detach();
  }

  /** Brings the book back over the Atlas view: its window closes, its panel opens. */
  back(sha256: string): void {
    this.parts.overlay.moved(sha256);
    this.close(sha256);
    void this.parts.overlay.show(sha256);
  }

  titleOf(sha256: string): string {
    return this.parts.overlay.titleOf(sha256);
  }

  show(view: BookWindowView, sha256: string): void {
    const other = this.views.get(sha256);
    if (other && other !== view) {
      view.leaf.detach();
      return;
    }
    this.views.set(sha256, view);
    void this.loaded().then(() => {
      if (!this.parts.library.getSnapshot().books.some((book) => book.sha256 === sha256)) {
        if (this.views.get(sha256) === view) view.leaf.detach();
        return;
      }
      // A window just opened has its size a frame later: the book lays its pages and side panel out at that size.
      view.containerEl.win.requestAnimationFrame(() => {
        if (this.views.get(sha256) === view && !this.shown.has(view)) this.mount(view, sha256);
      });
    });
  }

  gone(view: BookWindowView): void {
    this.shown.get(view)?.('closed');
    this.shown.delete(view);
    if (view.sha256 && this.views.get(view.sha256) === view) this.views.delete(view.sha256);
  }

  /** Takes every book out of its window, the windows staying: the importer is unloading, and Obsidian keeps them. */
  release(): void {
    for (const take of [...this.shown.values()]) take('gone');
    this.shown.clear();
    this.views.clear();
  }

  /** Closes the windows Obsidian restored with no book named, once the library has read its books. */
  async closeUnnamed(): Promise<void> {
    await this.loaded();
    for (const leaf of this.app.workspace.getLeavesOfType(BOOK_WINDOW_VIEW)) {
      if (leaf.view instanceof BookWindowView && !leaf.view.sha256) leaf.detach();
    }
  }

  /** Once the library has read its books. */
  private loaded(): Promise<void> {
    const { library } = this.parts;
    if (library.getSnapshot().loaded) return Promise.resolve();
    return new Promise((done) => {
      const stop = library.subscribe(() => {
        if (!library.getSnapshot().loaded) return;
        stop();
        done();
      });
    });
  }

  private mount(view: BookWindowView, sha256: string): void {
    const { contentEl, containerEl } = view;
    containerEl.addClass('asi-importer');
    contentEl.empty();
    const frame = contentEl.createDiv({ cls: 'asi-importer asi-book-window' });
    const host = frame.createDiv({ cls: 'asi-panel__host asi-importer asi-view' });
    host.setAttribute('data-atlas-panel', 'full');
    host.tabIndex = -1;
    const controls = frame.createDiv();
    const listeners = new Set<() => void>();
    const shape = windowHandle(frame, () => this.close(sha256), () => this.focus(sha256), () => listeners.forEach((listener) => listener()));
    const take = this.parts.overlay.mountWindow(host, shape.handle, sha256);
    const root = createRoot(controls);
    const held = { subscribe: (listener: () => void) => (listeners.add(listener), () => { listeners.delete(listener); }), getSnapshot: shape.held };
    root.render(React.createElement(PortalRoot, { host: controls, children: React.createElement(WindowButtons, { held, onBack: () => this.back(sha256) }) }));
    host.focus({ preventScroll: true });
    this.shown.set(view, (end) => {
      shape.closing();
      take(end);
      root.unmount();
      contentEl.empty();
    });
  }
}

/** The books' windows of `plugin`, their view registered so Obsidian restores them; `overlay` hands books to them. */
export function registerBookWindows(plugin: Plugin, parts: WindowParts & { readonly overlay: BookOverlay }): BookWindows {
  const windows = new BookWindows(plugin.app, parts);
  parts.overlay.useWindows(windows);
  plugin.registerView(BOOK_WINDOW_VIEW, (leaf) => new BookWindowView(leaf, windows));
  plugin.app.workspace.onLayoutReady(() => void windows.closeUnnamed());
  plugin.register(() => windows.release());
  return windows;
}
