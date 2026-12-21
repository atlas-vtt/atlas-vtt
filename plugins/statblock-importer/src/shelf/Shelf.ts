import { BookSearchIndex } from '../read/bookSearchIndex';
import { WorkerTaskError } from '../worker/protocol';
import { ShelfNotes } from './shelfNotes';
import { Turns } from './turns';
import type { Handover, ShelfBook, ShelfDeps, ShelfHeld, ShelfPdf, ShelfSnapshot } from './shelfTypes';

/** Books never read for search before, read at one time: the search of all books never opens the whole library at once. */
const READ_AT_ONCE = 2;
/** Kept indexes brought into memory at one time: one after the other, so twenty of them never begin in one long task. */
const LOAD_AT_ONCE = 1;
/** How long the books' indexes stay in memory once no search of all books is open, so one opened again soon has them. */
const LINGER_MS = 30_000;
/** A change in several books within this time is told once. */
const TELL_EVERY_MS = 120;

interface Held extends ShelfHeld {
  readonly drop: () => void;
}

const EMPTY: ShelfSnapshot = { revision: 0, books: [], reading: 0, loading: 0, scanned: 0 };

/**
 * The library's books as one search reaches them all. While a search of all books is open (`hold`), each book's index
 * is in memory: the one an open book holds already, else one read from the file kept of it, which opens no PDF. A book
 * never read for search has its PDF opened and read in the background, `READ_AT_ONCE` books at a time, each closed
 * again once read; what is read is kept on disk, so it is read once. A book found scanned is counted once, as it is
 * found, and kept as scanned on disk. `LINGER_MS` after the last search closed, every index the shelf made is let go.
 *
 * It also carries what a search hands to a book it opens (`open`): the book's own search takes it (`take`).
 */
export class Shelf {
  private holds = 0;
  private readonly held = new Map<string, Held>();
  private snapshot: ShelfSnapshot = EMPTY;
  private readonly listeners = new Set<() => void>();
  private linger: number | null = null;
  private telling: number | null = null;
  private offBooks: (() => void) | null = null;
  private readonly reads = new Turns(READ_AT_ONCE);
  private readonly loads = new Turns(LOAD_AT_ONCE);
  /** Books whose PDF was not found or may not be copied from, this session: they are not tried again. */
  private readonly unread = new Set<string>();
  private readonly foundScanned = new Set<string>();
  private readonly handed = new Map<string, Handover>();
  private readonly takers = new Map<string, Set<() => void>>();
  private all = false;
  private readonly scopeListeners = new Set<() => void>();
  /** The highlights the user wrote on in each book, which the search of all books finds too. */
  readonly notes: ShelfNotes;

  constructor(private readonly deps: ShelfDeps) {
    this.notes = new ShelfNotes(deps.records);
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  readonly getSnapshot = (): ShelfSnapshot => this.snapshot;

  /** Whether a book's search looks in all books: chosen in one book's search, it holds in every book's until changed. */
  readonly allBooks = (): boolean => this.all;

  readonly onAllBooks = (listener: () => void): (() => void) => {
    this.scopeListeners.add(listener);
    return () => this.scopeListeners.delete(listener);
  };

  setAllBooks(all: boolean): void {
    if (this.all === all) return;
    this.all = all;
    for (const listener of this.scopeListeners) listener();
  }

  /** A search of all books is open: the books' indexes are brought into memory and kept until the returned function lets go. */
  hold(): () => void {
    this.holds++;
    if (this.linger !== null) window.clearTimeout(this.linger);
    this.linger = null;
    if (this.holds === 1) {
      this.offBooks ??= this.deps.onBooks(() => this.sync());
      this.sync();
    }
    let released = false;
    return () => {
      if (released) return;
      released = true;
      if (--this.holds > 0) return;
      // Reading of books never read stops at once; what is in memory stays a while. The books that waited for a
      // turn are stopped before a turn comes free, so none opens its PDF only to close it.
      const waited = this.reads.clear();
      for (const each of [...this.held.values()]) if (!this.terminal(each)) this.drop(each.book.sha256);
      for (const stopped of waited) stopped();
      this.linger = window.setTimeout(() => this.release(), LINGER_MS);
      this.tell();
    };
  }

  /** Lets every index go that the shelf made, and its memory with it. */
  release(): void {
    if (this.linger !== null) window.clearTimeout(this.linger);
    this.linger = null;
    if (this.holds > 0) return;
    this.offBooks?.();
    this.offBooks = null;
    for (const sha256 of [...this.held.keys()]) this.drop(sha256);
    this.foundScanned.clear();
    this.tell();
  }

  /** Shows `sha256`'s book and hands its search what was found there. */
  open(sha256: string, handover: Handover): void {
    this.handed.set(sha256, handover);
    for (const taker of this.takers.get(sha256) ?? []) taker();
    this.deps.show(sha256);
  }

  /** What was handed to the book's search and not taken yet; taken, it is gone. */
  take(sha256: string): Handover | null {
    const handover = this.handed.get(sha256) ?? null;
    this.handed.delete(sha256);
    return handover;
  }

  /** Calls `taker` whenever something is handed to the book's search. */
  onHandover(sha256: string, taker: () => void): () => void {
    const takers = this.takers.get(sha256) ?? new Set();
    this.takers.set(sha256, takers.add(taker));
    return () => takers.delete(taker);
  }

  private terminal(held: ShelfHeld): boolean {
    const { phase } = held.index.getProgress();
    return phase === 'ready' || phase === 'scanned' || phase === 'restricted';
  }

  /** Holds every book of the library that is not held, and lets go of those that left it; `again` is held anew whatever it is held by. */
  private sync(again: string | null = null): void {
    if (this.holds === 0) return;
    const books = this.deps.books();
    const wanted = new Set(books.map((book) => book.sha256));
    for (const sha256 of [...this.held.keys()]) if (!wanted.has(sha256)) this.drop(sha256);
    for (const book of books) {
      const before = this.held.get(book.sha256);
      const open = this.deps.openIndex(book.sha256);
      // A book opened since is searched through the index it holds itself.
      if (before && book.sha256 !== again && (before.index === open || !open)) continue;
      if (before) this.drop(book.sha256);
      if (!this.unread.has(book.sha256)) this.held.set(book.sha256, this.holdBook(book));
    }
    this.tell();
  }

  private drop(sha256: string): void {
    this.held.get(sha256)?.drop();
    this.held.delete(sha256);
  }

  private holdBook(book: ShelfBook): Held {
    const changed = (): void => this.tellSoon();
    const live = this.deps.openIndex(book.sha256);
    if (live) {
      // Its book let it rest, or closed: it is held anew, through whichever index the book has then.
      const rested = (): void => {
        if (live.getProgress().phase === 'idle') queueMicrotask(() => this.held.get(book.sha256)?.index === live && this.sync(book.sha256));
        changed();
      };
      const offs = [live.subscribe(rested), live.retain()];
      return { book, index: live, drop: () => offs.forEach((off) => off()) };
    }
    let pdf: Promise<ShelfPdf | null> | null = null;
    let free: (() => void) | null = null;
    let loaded: (() => void) | null = null;
    let onDisk = false;
    let dropped = false;
    const close = (): void => {
      void pdf?.then((opened) => opened?.close(), () => undefined);
      pdf = null;
      free?.();
      free = null;
      loaded?.();
      loaded = null;
    };
    const { files } = this.deps;
    const index = new BookSearchIndex({
      sha256: book.sha256,
      pageCount: book.pageCount,
      mayExtract: true,
      files: {
        read: async (sha256, pageCount) => {
          // One book's index after the other; the turn is given back once it is in memory.
          const turn = await this.loads.take();
          const kept = dropped ? null : await files.read(sha256, pageCount).catch(() => null);
          onDisk = kept !== null;
          if (kept === null || dropped) turn();
          else loaded = turn;
          return kept;
        },
        write: (sha256, data, wanted) => files.write(sha256, data, wanted),
        remove: (sha256) => files.remove(sha256),
      },
      indexPages: async (pages, signal, budgetMs) => {
        pdf ??= this.reads.take(signal).then((release) => {
          free = release;
          return this.deps.openPdf(book.sha256);
        });
        const opened = await pdf;
        if (!opened?.mayExtract) {
          this.unread.add(book.sha256);
          close();
          throw new WorkerTaskError('file-gone', 'The book is not read for search.');
        }
        return opened.indexPages(pages, signal, budgetMs);
      },
    });
    const off = index.subscribe(() => {
      const { phase } = index.getProgress();
      if (phase === 'ready' || phase === 'scanned') {
        if (phase === 'scanned' && !onDisk) this.foundScanned.add(book.sha256);
        close();
      }
      changed();
    });
    const release = index.retain();
    return {
      book,
      index,
      drop: () => {
        dropped = true;
        off();
        release();
        index.dispose();
        close();
      },
    };
  }

  private tellSoon(): void {
    this.telling ??= window.setTimeout(() => {
      this.telling = null;
      this.tell();
    }, TELL_EVERY_MS);
  }

  private tell(): void {
    if (this.telling !== null) {
      window.clearTimeout(this.telling);
      this.telling = null;
    }
    const books = [...this.held.values()].filter((each) => !this.unread.has(each.book.sha256)).sort((a, b) => a.book.title.localeCompare(b.book.title));
    const pending = this.holds === 0 ? [] : books.filter((each) => !this.terminal(each));
    const reading = pending.filter((each) => each.index.getProgress().phase === 'indexing').length;
    this.snapshot = { revision: this.snapshot.revision + 1, books, reading, loading: pending.length - reading, scanned: this.foundScanned.size };
    for (const listener of this.listeners) listener();
  }
}
