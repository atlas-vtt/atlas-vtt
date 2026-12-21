import type { TFile } from 'obsidian';
import { callOf, isRecord, isString, listOf } from './apiShape';

/** What a book says under its name on Atlas's Books tab, and how far its reading is (0 to 1) while it runs. */
export interface AtlasBookStatus {
  readonly line: string;
  readonly progress: number | null;
  /** The book was added and not opened since: Atlas marks its cover. An Atlas that knows no mark ignores it. */
  readonly unopened?: boolean;
}

/** A book being added, which Atlas shows as a card of its collection until it is listed no more. */
export interface AtlasPendingBook {
  readonly key: string;
  readonly name: string;
  readonly collectionId: string;
  readonly progress: number | null;
  /** The book's id once known: Atlas shows its card in place of the add's once the add is listed no more. */
  readonly bookId: string | null;
  /** Its cover's width over its height once its PDF is open; `null` before. An Atlas that knows none ignores it. */
  readonly aspect?: number | null;
}

/** A row of a book's menu on Atlas's Books tab; Atlas closes its asset manager before it runs. */
export interface AtlasBookMenuItem {
  readonly title: string;
  /** A Lucide icon id. */
  readonly icon: string;
  readonly run: () => void;
}

/** A page the user bookmarked in a book, offered when Atlas links a map pin to a book page. */
export interface AtlasBookBookmark {
  readonly bookId: string;
  /** 1-based page number, matching Atlas's `BookPageLink.page`. */
  readonly page: number;
  /** The user's name for the bookmark, or `''` if unnamed. */
  readonly name: string;
}

/** What the provider tells Atlas of a page preview (`AtlasBookProvider.showPage`). */
export interface AtlasPageShown {
  /** The page's width over its height, once known: Atlas shapes the box to it. */
  sized(aspect: number): void;
  /** The page is drawn in the host: Atlas takes away what it showed while it waited. */
  drawn(): void;
  /** The page cannot be shown (missing book/PDF or out-of-range page): Atlas says so in the box. */
  failed(): void;
}

/** A pinned book-page preview placed in the importer's book stash (`AtlasBookProvider.stashPage`). */
export interface AtlasStashPageRequest {
  readonly bookId: string;
  readonly label: string;
  readonly thumbnail?: string | null;
  readonly from?: unknown;
  readonly corner?: number | null;
  readonly target?: () => unknown;
  readonly onShow: () => void;
  readonly onClose: () => void;
}

/** What Atlas asks of the importer for its books. */
export interface AtlasBookProvider {
  readonly id: string;
  /**
   * Opens the book. `from` is where its cover stood on Atlas's Books tab, in window pixels, as Atlas began to close its
   * asset manager; an Atlas that knows none, or a book opened from elsewhere, gives none.
   */
  open(bookId: string, from?: unknown): void;
  /** Opens the book at the place a link names: `subpath` is the link's part after `#`. */
  openAt?(bookId: string, subpath: string): void;
  /**
   * Draws one page of the book, the one `subpath` names, into `host`, a box of Atlas's, with no reader UI around it.
   * Re-renders sharply once `host` settles after a resize, and returns what takes it away again.
   */
  showPage?(bookId: string, subpath: string, host: HTMLElement, shown: AtlasPageShown): () => void;
  /** Places a pinned book-page preview into the importer's book stash; returns a remover that clears it silently. */
  stashPage?(request: AtlasStashPageRequest): () => void;
  /** The Books tab's Create: a PDF to choose, for the collection shown. */
  add(collectionId: string): void;
  drop(file: File | TFile, collectionId: string): void;
  status(bookId: string): AtlasBookStatus | null;
  /** Called whenever a status, a menu or the books being added may have changed. */
  subscribe(listener: () => void): () => void;
  menu(bookId: string): readonly AtlasBookMenuItem[];
  /** Pages the user bookmarked across the library's books, offered when Atlas links a map pin. */
  bookmarks?(): Promise<readonly AtlasBookBookmark[]>;
  /** The books being added, the one under way first; an Atlas that shows none never asks. */
  pending(): readonly AtlasPendingBook[];
  /** The user deleted the book in Atlas, which has taken it out of its library and trashes its PDF itself where asked. */
  forget(bookId: string): Promise<void>;
  /**
   * Shows the book for reading inside `host`, a box of Atlas's (its DM screen's), and returns what takes it away again.
   * Atlas calls it each time the box comes on screen; while the book holds the keys, those pressed in `host` go no further.
   * An Atlas that shows no books in its boxes never asks.
   */
  show?(bookId: string, host: HTMLElement): () => void;
  /**
   * Searches the text of the books of `collectionId` for `query` and shows what it finds inside `host`, a box of
   * Atlas's under its Books tab's books, and returns what takes it away again. Atlas calls it again with the same box as
   * the query or the collection changes, and calls the remover last returned as the box leaves. An Atlas that has no
   * such box never asks.
   */
  search?(query: string, collectionId: string, host: HTMLElement): () => void;
  /**
   * The book is in another collection now. `by` says who put it there: `'user'` moved it in Atlas's asset manager;
   * `'atlas'` placed it (its collection renamed or deleted, a hand-in naming a collection Atlas does not hold, books
   * placed as the provider registered). An Atlas that says nothing of who is heard as `'atlas'`.
   */
  collectionChanged(bookId: string, collectionId: string, by?: MovedBy): void;
}

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/** A box on screen as Atlas hands one in, in window pixels; null for anything that is not one. */
export function screenBoxOf(value: unknown): { x: number; y: number; width: number; height: number } | null {
  if (!isRecord(value)) return null;
  const { x, y, width, height } = value;
  return finite(x) && finite(y) && finite(width) && finite(height) && width > 0 && height > 0 ? { x, y, width, height } : null;
}

/** Who put a book in another collection: the user in Atlas, or Atlas itself. */
export type MovedBy = 'user' | 'atlas';

/** A book as Atlas's library takes it in. */
export interface AtlasBookUpsert {
  readonly id: string;
  readonly name: string;
  /** `null`: no collection known, and the book stays where Atlas has it (a new one goes to the default collection). */
  readonly collectionId: string | null;
  readonly coverPath: string | null;
  readonly pdfPath: string | null;
  /** When the user last worked on the book, in ms: Atlas's modified date of it, which its Books tab sorts by. */
  readonly workedAt: number;
  /** Its cover's width over its height; `null` where it is not known. An Atlas that knows none ignores it. */
  readonly aspect?: number | null;
}

/** A book of Atlas's library. */
export interface AtlasBookSummary {
  readonly id: string;
  readonly provider: string;
  /** The name Atlas shows, the user's own where they renamed the book there. */
  readonly name: string;
  /** The collection Atlas's library holds it in. */
  readonly collectionId: string;
}

/** Atlas's books: the importer's books are kept in its library and shown on its asset manager's Books tab. */
export interface AtlasBooks {
  setProvider(provider: AtlasBookProvider): () => void;
  upsert(book: AtlasBookUpsert): Promise<void>;
  remove(id: string): Promise<void>;
  /** Resolves once Atlas has read its books: before, an empty list would only mean "not read yet". */
  list(): Promise<readonly AtlasBookSummary[]>;
}

function bookSummaryOf(value: unknown): AtlasBookSummary | null {
  if (!isRecord(value) || !isString(value.id) || !isString(value.provider) || !isString(value.name) || !isString(value.collectionId)) return null;
  return { id: value.id, provider: value.provider, name: value.name, collectionId: value.collectionId };
}

export function booksOf(api: Record<string, unknown>): AtlasBooks | null {
  const setProvider = callOf(api.books, 'setProvider');
  const upsert = callOf(api.books, 'upsert');
  const remove = callOf(api.books, 'remove');
  const list = callOf(api.books, 'list');
  if (!setProvider || !upsert || !remove || !list) return null;
  return {
    setProvider: (provider) => {
      const taken: unknown = setProvider(provider);
      return () => {
        if (typeof taken === 'function') Reflect.apply(taken, undefined, []);
      };
    },
    upsert: async (book) => {
      await upsert(book);
    },
    remove: async (id) => {
      await remove(id);
    },
    list: async () => listOf(await list(), bookSummaryOf),
  };
}
