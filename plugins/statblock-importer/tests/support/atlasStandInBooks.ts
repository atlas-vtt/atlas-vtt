import type { AtlasApi, BookProvider, BookSummary, BookUpsert } from './atlasApi';
import { later, type CollectionPlace, type StandInLibrary } from './atlasStandInLibrary';
import { keptProvider, readBook } from './atlasStandInProvider';

/** Atlas's books file as every Atlas loaded on the vault reads it. */
export interface BooksFile {
  /** The books by id, in the order they came, each under its provider's name. */
  readonly held: Map<string, BookSummary>;
  /** The user's own name for a book, where they gave one on the Books tab. */
  readonly custom: Map<string, string>;
  /** When each book was last worked on, as its provider said, or changed in Atlas. */
  readonly modified: Map<string, number>;
  /** The uid of each book's collection as it was placed (Atlas's `collectionUid`); a book without one is found by its collection's id. */
  readonly uids: Map<string, string>;
  /** Written by a newer Atlas: read, and never written over; changes live in the memory of the Atlas that made them. */
  readOnly: boolean;
}

export function booksFile(): BooksFile {
  return { held: new Map(), custom: new Map(), modified: new Map(), uids: new Map(), readOnly: false };
}

type Books = Omit<BooksFile, 'readOnly'>;

const copyOf = (books: Books): Books => ({ held: new Map(books.held), custom: new Map(books.custom), modified: new Map(books.modified), uids: new Map(books.uids) });

function sameBooks(a: Books, b: Books): boolean {
  const same = <V>(x: ReadonlyMap<string, V>, y: ReadonlyMap<string, V>): boolean => x.size === y.size && [...x].every(([id, value]) => y.get(id) === value);
  return same(a.held, b.held) && same(a.custom, b.custom) && same(a.modified, b.modified) && same(a.uids, b.uids);
}

/** Where Atlas awaits in a call: a later task, unless a test that orders events hands in its own. */
export type Turn = () => Promise<void>;

/** Atlas's library of books as the stand-in keeps it. */
export interface StandInBooks {
  /** The provider registered now, as Atlas keeps it: only what Atlas calls of it. */
  readonly provider: () => BookProvider | null;
  /** The books held, by id: the books file until Atlas has read it (a test may put books in before), Atlas's own since. */
  readonly held: Map<string, BookSummary>;
  /** Every book `upsert` took, in order. */
  readonly upserts: BookUpsert[];
  /** Whether the Books tab shows the book now, so the user can act on it: a provider is registered and the books are read. */
  readonly shows: (id: string) => boolean;
  /** The name the Books tab shows for the book, the user's own where they gave one; `null` for a book Atlas does not hold. */
  readonly named: (id: string) => string | null;
  /** The user renames the book on the Books tab; an empty name, or the provider's, shows the provider's again. */
  readonly rename: (id: string, name: string) => Promise<boolean>;
  /** While true, Atlas cannot write its books file: every change rejects, and nothing of it is kept. */
  readonly failWrites: (failing: boolean) => void;
  /** While true, Atlas cannot reach its books file (a sync tool holds it): until Atlas has read it once, every call needing it rejects, and the next one tries again. */
  readonly failReads: (failing: boolean) => void;
  /** The user moves the book to another collection (Move to collection), and its provider hears `'user'`; resolves whether it moved. */
  readonly move: (id: string, collectionId: string) => Promise<boolean>;
  /** The user forgets the book: it leaves the library, and its provider is told without being waited for; resolves whether it went. */
  readonly forget: (id: string) => Promise<boolean>;
  /** The user deletes a collection: with a provider, its books leave the library and the provider forgets them; without one, they stay and are placed later. */
  readonly deleteCollection: (id: string) => Promise<void>;
  /** The user renames a collection's folder: its books follow it by its uid, and with a provider registered it hears `'atlas'` for each. */
  readonly renameCollection: (id: string, to: string) => Promise<void>;
}

const SAME = ['name', 'collectionId', 'coverPath', 'pdfPath', 'provider'] as const;

/**
 * Atlas's `books` as `src/app/api/apiBooks.ts` and `src/app/books/` have them: the books file is read on first use and
 * never again after it was read; every change is an edit of the books in Atlas's memory, one after the other, written
 * before it is kept (a change that changes nothing writes nothing), and a book is placed as `bookPlacement.ts` places it:
 * by its collection's uid, else its id, else in the default collection. `turn` is where Atlas awaits: past it, an Atlas
 * that unloaded meanwhile acts no more, but a write under way finishes.
 */
export function standInBooks(library: StandInLibrary, running: () => boolean, file: BooksFile = booksFile(), turn: Turn = later): { api: AtlasApi['books']; books: StandInBooks; release: () => void } {
  let provider: BookProvider | null = null;
  const upserts: BookUpsert[] = [];
  let memory: Books = copyOf(file);
  let loaded = false;
  let loading: Promise<void> | null = null;
  let failing = false;
  let unreachable = false;
  let lock: Promise<unknown> = Promise.resolve();
  const unloaded = (): Error => new Error('Atlas VTT has unloaded.');
  const stillRunning = (): void => {
    if (!running()) throw unloaded();
  };
  const load = (): Promise<void> => {
    loading ??= turn().then(() => {
      if (unreachable) throw new Error('Atlas could not reach books.json.');
      if (loaded) return;
      memory = copyOf(file);
      loaded = true;
    }).catch((error: unknown) => {
      loading = null;
      throw error;
    });
    return loading;
  };
  /** Atlas's `BookStore.edit`: after every earlier edit, on a copy, written where it changed anything, then kept. */
  const edit = async <T>(change: (books: Books) => T): Promise<T> => {
    await load();
    const run = lock.then(async () => {
      stillRunning();
      const draft = copyOf(memory);
      const result = change(draft);
      if (sameBooks(draft, memory)) return result;
      await turn();
      stillRunning();
      await turn();
      if (failing) throw new Error('Atlas could not write books.json.');
      if (!file.readOnly) for (const key of ['held', 'custom', 'modified', 'uids'] as const) {
        file[key].clear();
        for (const [id, value] of draft[key] as Map<string, never>) (file[key] as Map<string, never>).set(id, value);
      }
      memory = draft;
      return result;
    });
    lock = run.catch(() => undefined);
    return run;
  };
  const placement = async (): Promise<{ places: readonly CollectionPlace[]; defaultId: string }> => {
    await Promise.all([library.read(), turn()]);
    stillRunning();
    return { places: library.places(), defaultId: library.defaultId() ?? '' };
  };
  const placeOf = (books: Books, id: string, { places, defaultId }: { places: readonly CollectionPlace[]; defaultId: string }): CollectionPlace => {
    const uid = books.uids.get(id);
    const collection = books.held.get(id)?.collectionId;
    return places.find((each) => uid !== undefined && each.uid === uid) ?? places.find((each) => each.id === collection) ?? places.find((each) => each.id === defaultId) ?? { id: defaultId, uid: defaultId };
  };
  const put = (books: Books, book: BookSummary, uid: string, at: number): void => {
    books.held.set(book.id, Object.freeze({ ...book, tags: Object.freeze([...book.tags]) }));
    books.uids.set(book.id, uid);
    books.modified.set(book.id, at);
  };
  const take = (books: Books, id: string): void => {
    for (const key of ['held', 'custom', 'modified', 'uids'] as const) books[key].delete(id);
  };
  /** The provider registered now, where `book` is one of its books. */
  const providerOf = (book: BookSummary | undefined): BookProvider | null => (book && provider?.id === book.provider ? provider : null);
  const tellMoved = (moved: readonly BookSummary[], by: 'user' | 'atlas'): void => {
    for (const book of moved) providerOf(book)?.collectionChanged(book.id, book.collectionId, by);
  };
  const tellForgotten = (forgotten: readonly BookSummary[]): void => {
    for (const book of forgotten) void providerOf(book)?.forget(book.id);
  };
  /** Atlas's `placeBooks`: every book in its collection as the library has it now; the books moved. */
  const followCollections = async (): Promise<void> => {
    const context = await placement();
    const moved = await edit((books) => [...books.held.values()].flatMap((book) => {
      const place = placeOf(books, book.id, context);
      if (place.id === book.collectionId && place.uid === books.uids.get(book.id)) return [];
      if (place.id === book.collectionId) {
        books.uids.set(book.id, place.uid);
        return [];
      }
      put(books, { ...book, collectionId: place.id }, place.uid, Date.now());
      return [books.held.get(book.id) as BookSummary];
    }));
    stillRunning();
    tellMoved(moved, 'atlas');
  };
  const shows = (id: string): boolean => running() && provider !== null && loaded && memory.held.has(id);
  const removed = (books: Books, ids: readonly string[]): BookSummary[] => ids.flatMap((id) => {
    const book = books.held.get(id);
    if (!book) return [];
    take(books, id);
    return [book];
  });
  const api: AtlasApi['books'] = {
    setProvider: (value) => {
      const next = running() ? keptProvider(value) : null;
      if (!next) return () => undefined;
      provider = next;
      void followCollections().catch(() => undefined);
      return () => {
        if (provider === next) provider = null;
      };
    },
    upsert: async (value) => {
      stillRunning();
      const registered = provider;
      if (!registered) throw new Error('Atlas books.upsert: no book provider is registered.');
      const book = readBook(value);
      const context = await placement();
      const { stored, asked } = await edit((books) => {
        const before = books.held.get(book.id);
        const named = context.places.find((each) => each.id === book.collectionId);
        const place = named ?? (before ? placeOf(books, book.id, context) : placeOf(books, '', context));
        const workedAt = book.workedAt === null ? null : Math.max(books.modified.get(book.id) ?? 0, book.workedAt);
        const next: BookSummary = { id: book.id, name: book.name, collectionId: place.id, tags: before?.tags ?? [], coverPath: book.coverPath, pdfPath: book.pdfPath, provider: registered.id };
        const unchanged = before && SAME.every((key) => before[key] === next[key]) && books.uids.get(book.id) === place.uid && (workedAt === null || workedAt === books.modified.get(book.id));
        if (!unchanged) put(books, next, place.uid, workedAt ?? Date.now());
        return { stored: books.held.get(book.id) as BookSummary, asked: book.collectionId ?? before?.collectionId ?? null };
      });
      stillRunning();
      upserts.push(value);
      if (asked !== null && stored.collectionId !== asked) registered.collectionChanged(stored.id, stored.collectionId, 'atlas');
      await turn();
    },
    remove: async (id) => {
      if (!running()) return;
      const registered = provider;
      if (!registered) throw new Error('Atlas books.remove: no book provider is registered.');
      if (typeof id !== 'string') return;
      await edit((books) => removed(books, books.held.get(id)?.provider === registered.id ? [id] : [])).catch((error: unknown) => {
        if (running()) throw error;
      });
    },
    list: async () => {
      if (!running()) return [];
      await load();
      await turn();
      if (!running()) return [];
      return Object.freeze([...memory.held.values()].map((book) => Object.freeze({ ...book, name: memory.custom.get(book.id) ?? book.name })));
    },
  };
  const books: StandInBooks = {
    provider: () => provider,
    get held() {
      return loaded ? memory.held : file.held;
    },
    upserts,
    shows,
    named: (id) => {
      const books = loaded ? memory : file;
      const book = books.held.get(id);
      return book ? books.custom.get(id) ?? book.name : null;
    },
    rename: async (id, name) => {
      if (!shows(id)) return false;
      return edit((books) => {
        const book = books.held.get(id);
        if (!book) return false;
        const trimmed = name.trim();
        if (trimmed === '' || trimmed === book.name) books.custom.delete(id);
        else books.custom.set(id, trimmed);
        books.modified.set(id, Date.now());
        return true;
      }).catch(() => false);
    },
    failWrites: (next) => { failing = next; },
    failReads: (next) => { unreachable = next; },
    move: async (id, collectionId) => {
      if (!shows(id)) return false;
      const context = await placement().catch(() => null);
      const place = context?.places.find((each) => each.id === collectionId);
      if (!place) return false;
      const moved = await edit((books) => {
        const book = books.held.get(id);
        if (!book || book.collectionId === place.id) return [];
        put(books, { ...book, collectionId: place.id }, place.uid, Date.now());
        return [books.held.get(id) as BookSummary];
      }).catch(() => []);
      tellMoved(moved, 'user');
      return moved.length > 0;
    },
    forget: async (id) => {
      if (!shows(id)) return false;
      const gone = await edit((books) => removed(books, [id])).catch(() => []);
      tellForgotten(gone);
      return gone.length > 0;
    },
    deleteCollection: async (id) => {
      // The asset manager offers to delete a collection it shows, never the default one.
      if (!running() || id === library.defaultId() || !library.places().some((each) => each.id === id)) return;
      if (!provider) {
        library.remove(id);
        return;
      }
      // Another provider's books stay (Atlas's `booksIn`): it could not be told they were forgotten.
      const registered = provider;
      const taken = await edit((books) => removed(books, [...books.held.values()].filter((book) => book.provider === registered.id && book.collectionId === id).map((book) => book.id))).catch(() => []);
      try {
        await turn();
        library.remove(id);
      } finally {
        const held = new Set(library.places().map((each) => each.id));
        const went = taken.filter((book) => !held.has(book.collectionId));
        if (taken.length > 0) await edit((books) => { removed(books, went.map((book) => book.id)); }).catch(() => undefined);
        tellForgotten(went.filter((book) => !memory.held.has(book.id)));
      }
    },
    renameCollection: async (id, to) => {
      if (!running() || !library.rename(id, to) || !provider) return;
      await followCollections().catch(() => undefined);
    },
  };
  return { api, books, release: () => { provider = null; } };
}
