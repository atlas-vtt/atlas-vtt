import React from 'react';
import { createRoot } from 'react-dom/client';
import { Scope, type App } from 'obsidian';
import { workOf } from '../book/bookWork';
import { t } from '../i18n';
import type { PanelEnd, PanelHandle } from '../panels/LayerPanel';
import type { Rect } from '../panels/panelGeometry';
import type { PanelLayers } from '../panels/PanelLayers';
import { PlaceInbox } from '../read/placeInbox';
import type { BookPlace } from '../read/readerTypes';
import { scopeWhileFocused } from '../ui/common/scopeWhileFocused';
import { PortalRoot } from '../ui/common/PortalRoot';
import { BookPage } from '../ui/panel/BookPage';
import type { BookName } from '../ui/panel/PanelContext';
import { PanelModalProvider } from '../ui/common/panelModal';
import { panelImporter, type PanelParts } from '../ui/panel/panelImporter';
import { registerScanKeys, ScanKeys } from '../ui/read/scanKeys';
import type { Importer } from './Importer';
import { BookRests } from './bookRests';
import { KeptViews } from './keptViews';
import { extractsIn } from './extracts';

/** What a book's panel reaches of the importer. */
export type OverlayImporter = PanelParts & Pick<Importer, 'covers' | 'atlasNames'>;

/** Where a book can have a window of its own instead of a panel (`BookWindows`). */
export interface BookWindowsLink {
  available(): boolean;
  has(sha256: string): boolean;
  open(sha256: string): void;
  focus(sha256: string): void;
  close(sha256: string): void;
  release(): void;
}

/** A book as its panels show it: the inbox of the page mounted for it, the place the last link asked for that no page took yet, and its latest show. */
interface ShownBook {
  page: PlaceInbox | null;
  asked: BookPlace | null;
  showing: object | null;
}

/**
 * The books in the importer's panels over the Atlas view: one panel per book, which floats, shows over the whole view
 * or is stashed. A stashed panel stays mounted. Closing a panel takes only the page away; the book's reading or import
 * goes on in its job, and its PDF's worker is let go once no view shows the book for a while (`rests`).
 *
 * What a show does when Atlas's view answers is decided by the book's state then. A place a link asked for is taken
 * only by a page that is mounted and stays: the one the latest show mounted, or showed again where it stood. A show that
 * never mounted takes nothing and leaves nothing behind. A place a page had not taken when it went (its panel moved, or
 * its view closed) passes to the page that comes; a close of the book's panel, by the importer or its own button, drops it.
 */
export class BookOverlay {
  private readonly books = new Map<string, ShownBook>();
  private readonly listeners = new Set<() => void>();
  /** When a book's PDF worker is let go, as the panels and the DM screen show it. */
  readonly rests: BookRests;
  private windows: BookWindowsLink | null = null;
  private readonly kept = new KeptViews();

  constructor(private readonly app: App, private readonly importer: OverlayImporter, private readonly layers: PanelLayers) {
    this.rests = new BookRests((sha256) => importer.sessions.forBook(sha256)?.rest());
  }

  /** Where books may have windows of their own from now on: a book with one is shown there, and a panel moves into one. */
  useWindows(windows: BookWindowsLink): void {
    this.windows = windows;
  }

  /** The books whose page is mounted in a panel or a window of its own, by their PDFs' hashes, stashed ones included. */
  get booksOpen(): readonly string[] {
    return [...this.books].flatMap(([sha256, book]) => (book.page ? [sha256] : []));
  }

  /** Calls `listener` whenever a panel opens or closes. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /**
   * Shows the book in its panel: the panel it has, brought out of the stash and to the front, else a new one; `place`
   * is shown in its reader. Opened `from` its cover on Atlas's Books tab (window pixels), the book flies from there.
   * Without an Atlas to show it in, nothing shows (`Importer` says why).
   */
  async show(sha256: string, place: BookPlace | null = null, from: Rect | null = null): Promise<void> {
    if (this.windows?.has(sha256)) {
      this.showInWindow(sha256, place);
      return;
    }
    if (!this.layers.available()) return;
    const asking = this.bookOf(sha256);
    if (place) asking.asked = place;
    const showing = {};
    asking.showing = showing;
    // A panel moved from another view mounts its page anew: the old page, still leaving, keeps its own inbox.
    let page: PlaceInbox | null = null;
    const handle = await this.layers.open({
      key: sha256,
      label: () => this.title(sha256),
      cover: () => this.cover(sha256),
      mount: (host, panel) => {
        page = new PlaceInbox();
        return this.mount(host, panel, sha256, page);
      },
      onClose: (end) => this.closed(sha256, page, end),
      ...(this.windows?.available() && { popOut: () => this.moveToWindow(sha256) }),
    }, from);
    const book = this.books.get(sha256);
    if (!book || book.showing !== showing) return;
    book.showing = null;
    if (handle && book.page) this.hand(book, book.page);
    else if (!handle) {
      book.asked = null;
      if (!book.page) this.books.delete(sha256);
    }
  }

  /** Closes the book's panel or window, a show of it still waiting for its view included, and drops a place a link asked for that no page took. */
  close(sha256: string): void {
    this.layers.close(sha256);
    this.windows?.close(sha256);
    this.books.delete(sha256);
  }

  /**
   * Mounts the book's page into `host`, in a window of its own (`BookWindows`), as a panel's page: the place a link asked
   * for comes to it. What it returns takes the page out, with why its window went.
   */
  mountWindow(host: HTMLElement, handle: PanelHandle, sha256: string): (end: PanelEnd) => void {
    const inbox = new PlaceInbox();
    const unmount = this.mount(host, handle, sha256, inbox);
    return (end) => {
      this.closed(sha256, inbox, end);
      unmount();
    };
  }

  /** The book is coming back from its window: its panel keeps the tool that was on there. */
  moved(sha256: string): void {
    this.kept.moved(sha256);
  }

  /** The book's name, as its panel, its window and its stash card show it. */
  titleOf(sha256: string): string {
    return this.title(sha256);
  }

  /** Closes every book's panel at once: the importer is going, and its pages with it. */
  closeAll(): void {
    this.layers.release();
    this.windows?.release();
    this.books.clear();
    this.rests.stop();
  }

  private bookOf(sha256: string): ShownBook {
    const known = this.books.get(sha256);
    if (known) return known;
    const book: ShownBook = { page: null, asked: null, showing: null };
    this.books.set(sha256, book);
    return book;
  }

  private moveToWindow(sha256: string): void {
    this.kept.moved(sha256);
    this.windows?.open(sha256);
  }

  /** The book in its window: a place asked for goes to its page there, and the window comes to the front. */
  private showInWindow(sha256: string, place: BookPlace | null): void {
    const book = this.bookOf(sha256);
    if (place) book.asked = place;
    if (book.page) this.hand(book, book.page);
    this.windows?.focus(sha256);
  }

  private hand(book: ShownBook, page: PlaceInbox): void {
    if (book.asked) page.send(book.asked);
    book.asked = null;
  }

  private mount(host: HTMLElement, panel: PanelHandle, sha256: string, inbox: PlaceInbox): () => void {
    const book = this.bookOf(sha256);
    const shown = book.page !== null;
    // The page this one replaces leaves: a place it had not taken comes here, unless a link asked for another since.
    book.asked ??= book.page?.take() ?? null;
    book.page = inbox;
    this.hand(book, inbox);
    if (!shown) this.changed();
    const release = this.rests.hold(sha256);
    host.classList.add('asi-importer', 'asi-view');
    const keys = new ScanKeys();
    const scope = new Scope(this.app.scope);
    const unbindEscape = registerScanKeys(scope, keys);
    const focused = scopeWhileFocused(this.app, panel.frame ?? host, scope);
    const stopPlace = panel.onPlace((place) => {
      if (place === 'stashed') focused.leave();
    });
    const stopCover = this.followCover(sha256, panel);
    const name = this.followName(sha256, panel);
    const root = createRoot(host);
    const page = React.createElement(BookPage, { key: sha256, sha256, keys, inbox, name, importer: panelImporter(this.importer, panel), kept: this.kept.next(sha256) });
    root.render(React.createElement(PortalRoot, { host, children: React.createElement(PanelModalProvider, { panel, children: page }) }));
    return () => {
      root.unmount();
      stopPlace();
      focused.stop();
      unbindEscape();
      stopCover();
      name.stop();
      keys.clear();
      this.putAwayImported(sha256);
      release();
    };
  }

  /**
   * What an import made stays shown until no page shows the book any more; a book shown again then shows the book. An
   * import that ended while no page showed the book (its view went meanwhile) is shown by the next page that does.
   */
  private putAwayImported(sha256: string): void {
    if (this.books.get(sha256)?.page) return;
    const job = this.importer.sessions.forBook(sha256);
    const work = job && workOf(job);
    if (work?.store.getState().step === 'saved') work.book.reopen();
    const { library } = this.importer;
    void Promise.all([work?.book.flush(), job?.reader.save()]).then(() => (typeof library.flush === 'function' ? library.flush() : undefined));
  }

  /** The panel's stash card shows the book's cover as it is drawn and forgotten; it opened with the cover of its mount. */
  private followCover(sha256: string, panel: PanelHandle): () => void {
    let shown = this.cover(sha256);
    return this.importer.covers.subscribe(() => {
      const cover = this.cover(sha256);
      if (cover === shown) return;
      shown = cover;
      panel.setCover(cover);
    });
  }

  /**
   * The book's name in its panel, its page and its stash card follows the book's in Atlas's library: known once Atlas
   * has listed it, and renamed there. The panel opened with the name of its mount.
   */
  private followName(sha256: string, panel: PanelHandle): BookName & { readonly stop: () => void } {
    let shown = this.title(sha256);
    const listeners = new Set<() => void>();
    const follow = (): void => {
      const title = this.title(sha256);
      if (title === shown) return;
      shown = title;
      panel.setLabel(title);
      for (const listener of [...listeners]) listener();
    };
    const stops = [this.importer.atlasNames.subscribe(follow), this.importer.library.subscribe(follow)];
    return {
      subscribe: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      getSnapshot: () => shown,
      stop: () => stops.forEach((stop) => stop()),
    };
  }

  private cover(sha256: string): string | null {
    const { covers } = this.importer;
    return covers.getSnapshot().has(sha256) ? covers.src(sha256) : null;
  }

  /**
   * The page `inbox` belongs to goes: a panel closed drops the place a link asked for; one that went with its view keeps
   * it, and a place its page had not taken, for the page that comes.
   */
  private closed(sha256: string, inbox: PlaceInbox | null, end: PanelEnd): void {
    const book = this.books.get(sha256);
    if (!book || book.page !== inbox) return;
    book.page = null;
    const untaken = inbox?.take() ?? null;
    book.asked = end === 'closed' ? null : book.asked ?? untaken;
    if (!book.asked && !book.showing) this.books.delete(sha256);
    this.changed();
  }

  private changed(): void {
    for (const listener of this.listeners) listener();
  }

  private title(sha256: string): string {
    const named = this.importer.atlasNames.name(sha256);
    return named ?? this.importer.library.getSnapshot().books.find((book) => book.sha256 === sha256)?.title ?? t(extractsIn(this.importer.sessions) ? 'shell.tabTitleEmpty' : 'tokens.untitled');
  }
}
