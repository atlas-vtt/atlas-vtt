import React from 'react';
import { createRoot } from 'react-dom/client';
import { Scope, type App } from 'obsidian';
import { screenBoxOf, type AtlasStashPageRequest } from '../atlas/atlasBooks';
import type { StashCardSpec } from '../panels/externalStash';
import type { PanelEnd, PanelHandle } from '../panels/LayerPanel';
import type { Rect } from '../panels/panelGeometry';
import type { PanelLayers } from '../panels/PanelLayers';
import { PlaceInbox } from '../read/placeInbox';
import type { BookPlace } from '../read/readerTypes';
import { scopeWhileFocused } from '../ui/common/scopeWhileFocused';
import { PortalRoot } from '../ui/common/PortalRoot';
import { BookPage } from '../ui/panel/BookPage';
import type { ViewPlace } from '../ui/panel/PanelContext';
import { PanelModalProvider } from '../ui/common/panelModal';
import { panelImporter, type PanelParts } from '../ui/panel/panelImporter';
import { registerScanKeys, ScanKeys } from '../ui/read/scanKeys';
import { clearWayBack } from '../ui/read/useWayBack';
import type { Importer } from './Importer';
import { BookRests } from './bookRests';
import { KeptViews } from './keptViews';
import { BookViewsRegister } from './bookViewRegister';
import type { BookWindowsLink } from './bookWindowsLink';
import type { BookStashLink } from './StashedBooks';
import { viewOf } from './bookViews';
import { putAwayImported } from './putAwayImported';
import { coverOf, followCover, followName, viewTitle, type Followed } from './panelFollow';

/** What a book's panel reaches of the importer. */
export type OverlayImporter = PanelParts & Pick<Importer, 'covers' | 'atlasNames'>;

/** A view of a book as its panel shows it: the inbox of the page mounted for it, the place the last link asked for that no page took yet, and its latest show. */
interface ShownBook {
  page: PlaceInbox | null;
  asked: BookPlace | null;
  showing: object | null;
}

/**
 * The books in the importer's panels over the Atlas view: a panel per view of a book (`bookViews.ts`: the book's own,
 * and up to two more on the same session), which floats, shows over the whole view or is stashed. A stashed panel stays
 * mounted. A book is shown in the view used last; another view opens at a place asked for (`openView`). Closing a panel takes only the page away; the book's reading or import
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
  private stash: BookStashLink | null = null;
  private readonly kept = new KeptViews();
  private readonly views = new BookViewsRegister();
  /** Views moving between a panel and a window of their own: they stay what they were among the book's views. */
  private readonly moving = new Set<string>();
  /** How each view's name is given anew, as a view of its book opens or closes. */
  private readonly names = new Map<string, () => void>();

  constructor(private readonly app: App, private readonly importer: OverlayImporter, private readonly layers: PanelLayers) {
    this.rests = new BookRests((sha256) => importer.sessions.forBook(sha256)?.rest());
  }

  /** Where books may have windows of their own from now on: a book with one is shown there, and a panel moves into one. */
  useWindows(windows: BookWindowsLink): void { this.windows = windows; }
  /** Persists stashed books across reloads and restores them lazily. */
  useStash(stash: BookStashLink): void { this.stash = stash; }
  /** Whether view `key` is currently mounted in a panel or window. */
  hasView(key: string): boolean { return Boolean(this.books.get(key)?.page || this.windows?.has(key)); }
  /** Places a stash-only card into the active view's stash. */
  stashCard(card: StashCardSpec): () => void { return this.layers.stashCard(card); }

  /** The books whose page is mounted in a panel or a window of its own, by their PDFs' hashes, stashed ones included. */
  get booksOpen(): readonly string[] { return [...new Set([...this.books].flatMap(([key, book]) => (book.page ? [viewOf(key).sha256] : [])))]; }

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
  show(sha256: string, place: BookPlace | null = null, from: Rect | null = null): Promise<void> { return this.showView(this.views.target(sha256), place, from); }

  /** Opens `place` in a new view of the book, else the page of the view used last; `false` where the book has as many views as it may (`MOST_VIEWS`). */
  openView(sha256: string, place: BookPlace | null): boolean {
    const key = this.views.next(sha256);
    if (!key) return false;
    const page = place?.page ?? this.kept.pageOf(this.views.target(sha256));
    if (page !== null) this.kept.startAt(key, page);
    void this.showView(key, place);
    return true;
  }

  /** Whether another view of the book may open: one shows it, and it has fewer views than it may (`MOST_VIEWS`). */
  canOpenView(sha256: string): boolean { return this.views.keysOf(sha256).length > 0 && this.views.next(sha256) !== null; }

  /** Shows the view `key` of a book, as `show` shows the book. */
  async showView(key: string, place: BookPlace | null = null, from: Rect | null = null): Promise<void> {
    if (this.windows?.has(key)) {
      this.stash?.shown(key);
      this.showInWindow(key, place);
      return;
    }
    if (!this.layers.available()) return;
    this.stash?.shown(key);
    const asking = this.bookOf(key);
    if (place) asking.asked = place;
    const showing = {};
    asking.showing = showing;
    // A panel moved from another view mounts its page anew: the old page, still leaving, keeps its own inbox.
    let page: PlaceInbox | null = null;
    const handle = await this.layers.open({
      key,
      label: () => this.title(key),
      cover: () => coverOf(this.importer.covers, viewOf(key).sha256),
      mount: (host, panel) => {
        page = new PlaceInbox();
        return this.mount(host, panel, key, page);
      },
      onClose: (end) => this.closed(key, page, end),
      ...(this.windows?.available() && { popOut: () => this.moveToWindow(key) }),
    }, from);
    const book = this.books.get(key);
    if (!book || book.showing !== showing) return;
    book.showing = null;
    if (handle && book.page) this.hand(book, book.page);
    else if (!handle) {
      book.asked = null;
      if (!book.page) this.books.delete(key);
    }
  }

  /** Closes every view of the book, in a panel or a window, a show still waiting for its view included, and drops a place a link asked for that no page took. */
  close(sha256: string): void {
    this.stash?.forgot(sha256);
    const keys = new Set([sha256, ...this.views.keysOf(sha256), ...[...this.books.keys()].filter((key) => viewOf(key).sha256 === sha256)]);
    for (const key of keys) {
      this.closeView(key);
      this.windows?.close(key);
    }
  }

  /** Closes the panel of the view `key` alone, as the view moves into a window of its own. */
  closeView(key: string): void { this.layers.close(key); this.books.delete(key); }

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

  /** The view is coming back from its window: its panel keeps the tool that was on there, and its part among the book's views. */
  moved(key: string): void { this.kept.moved(key); this.moving.add(key); }

  /** Places a pinned book-page preview into the active view's book stash, falling back to the book's cover. */
  stashPage(request: AtlasStashPageRequest): () => void {
    const cover = request.thumbnail || coverOf(this.importer.covers, request.bookId);
    const from = screenBoxOf(request.from);
    const corner = typeof request.corner === 'number' && Number.isFinite(request.corner) && request.corner >= 0 ? request.corner : null;
    const target = request.target ? () => screenBoxOf(request.target?.()) : undefined;
    return this.layers.stashCard({ label: request.label, cover, ...(from && { from }), ...(corner !== null && { corner }), ...(target && { target }), onShow: request.onShow, onClose: request.onClose });
  }
  /** A view's name, as its panel, its window and its stash card show it. */
  titleOf(key: string): string { return this.title(key); }
  /** Closes every book's panel at once: the importer is going, and its pages with it. */
  closeAll(): void { this.layers.release(); this.windows?.release(); this.books.clear(); this.rests.stop(); }
  private bookOf(sha256: string): ShownBook {
    const known = this.books.get(sha256);
    if (known) return known;
    const book: ShownBook = { page: null, asked: null, showing: null };
    this.books.set(sha256, book);
    return book;
  }
  private moveToWindow(key: string): void { this.moved(key); this.windows?.open(key); }
  private showInWindow(sha256: string, place: BookPlace | null): void {
    const book = this.bookOf(sha256);
    if (place) book.asked = place;
    if (book.page) this.hand(book, book.page);
    this.windows?.focus(sha256);
  }
  private hand(book: ShownBook, page: PlaceInbox): void { if (book.asked) page.send(book.asked); book.asked = null; }

  private mount(host: HTMLElement, panel: PanelHandle, key: string, inbox: PlaceInbox): () => void {
    const { sha256, number } = viewOf(key);
    const book = this.bookOf(key);
    const shown = book.page !== null;
    // The page this one replaces leaves: a place it had not taken comes here, unless a link asked for another since.
    book.asked ??= book.page?.take() ?? null;
    book.page = inbox;
    this.hand(book, inbox);
    const role = this.views.opened(key);
    this.moving.delete(key);
    if (!shown) this.changed();
    const release = this.rests.hold(sha256);
    host.classList.add('asi-importer', 'asi-view');
    const keys = new ScanKeys();
    const scope = new Scope(this.app.scope);
    const unbindEscape = registerScanKeys(scope, keys);
    const frame = panel.frame ?? host;
    const focused = scopeWhileFocused(this.app, frame, scope);
    // The view pressed or focused is the one the book's card and a link from a note go to.
    const used = (): void => this.views.used(key);
    frame.addEventListener('pointerdown', used, true);
    frame.addEventListener('focusin', used);
    const stopPlace = panel.onPlace((place) => {
      if (place === 'stashed') { focused.leave(); this.stash?.stashed(key); }
      else this.stash?.shown(key);
    });
    const followed: Followed = { covers: this.importer.covers, names: [this.importer.atlasNames, this.importer.library] };
    const stopCover = followCover(followed, () => coverOf(this.importer.covers, sha256), panel);
    const name = followName(followed, () => this.title(key), panel);
    this.names.set(key, name.refresh);
    // The panel was opened with the name of a view the book did not show yet: its number comes with its mount.
    panel.setLabel(name.getSnapshot());
    this.renameViews(sha256);
    const view = { number, role, openView: (place: ViewPlace) => this.openView(sha256, { page: place.page, top: null, rect: null, color: null, pageTop: place.top }), canOpenView: () => this.canOpenView(sha256) };
    const root = createRoot(host);
    const page = React.createElement(BookPage, { key, sha256, keys, inbox, name, importer: panelImporter(this.importer, panel), kept: this.kept.next(key), view });
    root.render(React.createElement(PortalRoot, { host, children: React.createElement(PanelModalProvider, { panel, children: page }) }));
    return () => {
      root.unmount();
      frame.removeEventListener('pointerdown', used, true);
      frame.removeEventListener('focusin', used);
      stopPlace();
      focused.stop();
      unbindEscape();
      stopCover();
      name.stop();
      if (this.names.get(key) === name.refresh) this.names.delete(key);
      keys.clear();
      this.putAwayImported(sha256);
      release();
    };
  }

  private renameViews(sha256: string): void { for (const [key, refresh] of this.names) if (viewOf(key).sha256 === sha256) refresh(); }
  private putAwayImported(sha256: string): void { if (![...this.books].some(([key, book]) => book.page && viewOf(key).sha256 === sha256)) putAwayImported(this.importer, sha256); }

  /**
   * The page `inbox` belongs to goes: a panel closed drops the place a link asked for; one that went with its view keeps
   * it, and a place its page had not taken, for the page that comes.
   */
  private closed(key: string, inbox: PlaceInbox | null, end: PanelEnd): void {
    const book = this.books.get(key);
    if (!book || book.page !== inbox) return;
    book.page = null;
    // A view moving between a panel and a window stays what it was among the book's views.
    if (!this.moving.has(key)) {
      const { sha256, number } = viewOf(key);
      const wasPrimary = this.views.closed(key);
      if (!wasPrimary || number > 1) {
        this.kept.forget(key);
        const job = this.importer.sessions.forBook(sha256);
        if (job) clearWayBack(job, number);
      }
      this.renameViews(sha256);
    }
    const untaken = inbox?.take() ?? null;
    if (end === 'closed') this.stash?.closed(key);
    book.asked = end === 'closed' ? null : book.asked ?? untaken;
    if (!book.asked && !book.showing) this.books.delete(key);
    this.changed();
  }

  private changed(): void { for (const listener of this.listeners) listener(); }
  private title(key: string): string { return viewTitle(this.importer, key, this.views.shownNumber(key)); }
}
