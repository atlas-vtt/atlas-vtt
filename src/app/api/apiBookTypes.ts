import type { TFile } from 'obsidian';
import type { Remove } from './apiTypes';

/** The books part of the plugin API: the provider that reads books, and the books it hands Atlas. */

/**
 * What a book provider says of a book: one line, shown with the book's name where the pointer rests on its cover, and
 * how far a reading is (0 to 1) while it runs, a bar along the cover's foot.
 */
export interface BookStatus {
  readonly line: string;
  readonly progress: number | null;
  /** The book was added and has not been opened since: its cover carries a quiet mark until it is. */
  readonly unopened?: boolean;
}

/**
 * A book the provider is adding: shown on the Books tab, in its collection, from the moment the add begins until the
 * provider lists it no more, by then a book of the library.
 */
export interface PendingBook {
  /** The provider's own key for the add, the same while it runs. */
  readonly key: string;
  /** Shown on its card, which has no cover yet. */
  readonly name: string;
  readonly collectionId: string;
  /** How far the add has come, 0 to 1; null while the provider cannot say (the add waits its turn). */
  readonly progress: number | null;
  /**
   * The book's id once the provider knows it. While the add is listed, the book's own card is not shown; once it is
   * no longer listed, the book's card takes the place of the add's.
   */
  readonly bookId?: string | null;
  /**
   * The cover's width divided by its height, once the provider knows it; null or left out before. The card takes the
   * cover's shape from it, so the cover that follows stands in the same place.
   */
  readonly aspect?: number | null;
}

/** A box on screen, in CSS pixels of the window from its top left corner. */
export interface BookRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** A row a book provider adds to a book's menu in the asset manager. */
export interface BookMenuItem {
  readonly title: string;
  /** A Lucide icon id, as Obsidian's `setIcon` takes it. */
  readonly icon: string;
  readonly run: () => void;
}

/** A page the user bookmarked in a book, offered when linking a map pin to a book page. */
export interface BookBookmark {
  readonly bookId: string;
  /** 1-based page number, matching `BookPageLink.page`. */
  readonly page: number;
  /** The user's name for the bookmark, or `''` if unnamed. */
  readonly name: string;
}

/** What a provider tells of a page it shows (`BookProvider.showPage`). */
export interface PageShown {
  /** The page's width over its height, as soon as it is known: Atlas shapes the box to it. */
  sized(aspect: number): void;
  /** The page is drawn: Atlas takes away what it showed while it waited. */
  drawn(): void;
  /** The page cannot be shown (the book or its PDF is missing, the page is past its end): Atlas says so in the box. */
  failed(): void;
}

/** A pinned book-page preview placed in the companion's book stash (`BookProvider.stashPage`). */
export interface StashPageRequest {
  readonly bookId: string;
  readonly label: string;
  /** Optional thumbnail data URL of the rendered page; provider falls back to the book's cover when omitted. */
  readonly thumbnail?: string | null;
  /** Where the preview stands on screen (window CSS pixels) as it enters the stash, so it can fly into its stash card. */
  readonly from?: BookRect | null;
  /** Corner radius of the preview in CSS pixels, matching its frame during flight. */
  readonly corner?: number | null;
  /** Where the preview will stand on screen (window CSS pixels) when brought back out of the stash. */
  readonly target?: () => BookRect | null;
  readonly onShow: () => void;
  readonly onClose: () => void;
}

/**
 * The plugin that reads books: Atlas shows its books on the asset manager's Books tab and asks it to open, add and
 * delete them. Only one provider is registered at a time.
 */
export interface BookProvider {
  /** The plugin's id; books it hands in are recorded as its own. */
  readonly id: string;
  /**
   * Opens the book; the asset manager closes first. `from` is where the book's cover stood on the Books tab as the
   * asset manager began to close, for a provider that shows the book coming from there. A book opened elsewhere than
   * from its card is opened without it, and a provider may ignore it.
   */
  open(bookId: string, from?: BookRect): void;
  /** Opens the book at a link's place: `subpath` is the link's part after `#`, such as `page=12&rect=72,500,300,540`. */
  openAt?(bookId: string, subpath: string): void;
  /**
   * Draws one page of the book, the one a link's `subpath` names, into `host`, a box of Atlas's, and nothing else: no
   * reader around it. The page fills the box (its shape is the page's once `sized` was told) sharp at the screen's pixel
   * density. While the box changes size the page drawn is stretched with it, and drawn anew, sharp, once the size holds
   * still. Returns what takes it away again; nothing is drawn after that.
   */
  showPage?(bookId: string, subpath: string, host: HTMLElement, shown: PageShown): Remove;
  /** Places a pinned book-page preview in the provider's book stash beside stashed books; returns a remover that takes it out silently. */
  stashPage?(request: StashPageRequest): Remove;
  /** Lets the user choose a PDF to add to the collection (the Books tab's Create and empty state). */
  add(collectionId: string): void;
  /** A PDF dropped on the Books tab, to add to the collection. */
  drop(file: File | TFile, collectionId: string): void;
  /** The book's status line and reading progress; null for none. */
  status(bookId: string): BookStatus | null;
  /** Calls `listener` whenever a status, a menu or the books being added may have changed. */
  subscribe(listener: () => void): Remove;
  /** The books being added now, in the order they are added: the first is under way, the others wait their turn. */
  pending?(): readonly PendingBook[];
  /**
   * Shows the book for reading inside `host`, a box of Atlas's that the provider fills, and returns what takes it
   * away again. Atlas calls it each time the place comes on screen and calls the remover as it leaves. While the book
   * holds the keys, those pressed in `host` reach its elements and go no further.
   */
  show?(bookId: string, host: HTMLElement): Remove;
  /**
   * Searches the text of the books of `collectionId` for `query` and shows what it finds inside `host`, a box of
   * Atlas's under the Books tab's books, and returns what takes it away again. While the box stays, Atlas calls it again
   * with the same box whenever the query or the collection changes, for the new results in place of the old, and calls
   * the remover it was last given as the box leaves. A result the provider opens closes the asset manager first
   * (`assetManager.close`).
   */
  search?(query: string, collectionId: string, host: HTMLElement): Remove;
  /** Rows of its own for the book's menu, after Atlas's Open. */
  menu?(bookId: string): readonly BookMenuItem[];
  /** Pages the user bookmarked across the provider's books, offered when linking a map pin. */
  bookmarks?(): Promise<readonly BookBookmark[]>;
  /**
   * The user deleted the book in the asset manager (after confirming), or the collection it was in; Atlas has removed
   * it from the library. The provider deletes everything it kept of the book, such as what the user marked in it, and
   * leaves what was made from it (notes, tokens) and its PDF, which Atlas moves to the trash itself where the user asked.
   */
  forget(bookId: string): Promise<void>;
  /**
   * The book is in another collection now. `by` says who put it there: `'user'` moved it in the asset manager;
   * `'atlas'` placed it (its collection was renamed or deleted, a hand-in named a collection the library does not
   * hold, or books were placed as the provider registered).
   */
  collectionChanged(bookId: string, collectionId: string, by: 'user' | 'atlas'): void;
}

/** A book as a provider hands it to `books.upsert`. */
export interface BookUpsert {
  /** The PDF's SHA-256. */
  readonly id: string;
  /** The provider's name for the book. A name the user gave it in Atlas is shown instead, and an upsert never changes it. */
  readonly name: string;
  /**
   * Where the book goes. Null, or a collection the library does not hold, leaves the book where it is, or puts a new
   * one in the default collection; where the book is then elsewhere than named, or than it was (its collection renamed
   * or gone), `collectionChanged` says where.
   */
  readonly collectionId: string | null;
  /** A vault or adapter path of the cover picture; null while there is none. */
  readonly coverPath: string | null;
  readonly pdfPath: string | null;
  /**
   * When the user last worked on the book (read, opened, edited or imported from it), in ms since the epoch: the
   * book's modified date, so a library sorted by date shows it first. Left out, a change the upsert makes stamps it.
   */
  readonly workedAt?: number | null;
  /**
   * The cover's width divided by its height, kept with the book so its card has the cover's shape before the picture
   * has loaded. Null takes it away; left out keeps what the book has.
   */
  readonly aspect?: number | null;
}

/** A book of the library as `books.list` names it. */
export interface BookSummary {
  readonly id: string;
  /** The name the library shows: the user's own where they renamed the book in Atlas, else the provider's. */
  readonly name: string;
  readonly collectionId: string;
  readonly tags: readonly string[];
  readonly coverPath: string | null;
  readonly pdfPath: string | null;
  /** The cover's width divided by its height, as the provider last gave it; null for none. */
  readonly aspect: number | null;
  /** The id of the plugin whose book it is. */
  readonly provider: string;
}
