import type { App, DataAdapter } from 'obsidian';
import { stopIfUnloaded, type Running } from '../api/apiRunning';
import { SerialLock } from '../utils/serialLock';
import { preserveUnreadableMetadata } from '../services/assetMetadataFile';
import { BOOKS_FILE, BOOKS_TEMPORARY_FILE, readBooksText, serializeBooks } from './booksFile';
import type { BookAsset } from './bookTypes';

/** The books by id, as an edit changes them. */
export type BookMap = Map<string, BookAsset>;

type BookFiles = Pick<DataAdapter, 'exists' | 'read' | 'write' | 'remove' | 'rename' | 'mkdir' | 'copy'>;

const NO_BOOKS: readonly BookAsset[] = [];

/**
 * The library's books (`bookTypes.ts`): read from their file once, changed only through `edit`, one edit after the
 * other, each written before it is kept.
 * One per app; released when the plugin unloads, after which it writes and copies aside nothing.
 */
export class BookStore {
  private static readonly instances = new WeakMap<App, BookStore>();

  static forApp(app: App): BookStore {
    const held = BookStore.instances.get(app);
    if (held) return held;
    const store: BookStore = new BookStore(app.vault.adapter, () => BookStore.instances.get(app) === store);
    BookStore.instances.set(app, store);
    return store;
  }

  static release(app: App): void {
    BookStore.instances.get(app)?.listeners.clear();
    BookStore.instances.delete(app);
  }

  private books: ReadonlyMap<string, BookAsset> = new Map();
  private snapshot: readonly BookAsset[] = NO_BOOKS;
  private loading: Promise<void> | null = null;
  private loaded = false;
  /** Read from a newer Atlas's file, which this version never writes over. */
  private readOnly = false;
  private readonly writes = new SerialLock();
  private readonly listeners = new Set<() => void>();

  /** `running` says no from Atlas's unload on: a load or an edit under way then, or waiting its turn, acts no more. */
  constructor(private readonly files: BookFiles, private readonly running: Running) {}

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  /** The books as loaded; none until `load` has read the file. A new array after every change. */
  readonly getSnapshot = (): readonly BookAsset[] => this.snapshot;

  /** Whether `load` has read the file; the snapshot changes when it has. */
  isLoaded(): boolean {
    return this.loaded;
  }

  get(id: string): BookAsset | undefined {
    return this.books.get(id);
  }

  /** Reads the file once; later calls wait for the same reading, or read again after one that failed. */
  load(): Promise<void> {
    this.loading ??= this.read().then(
      (books) => {
        this.loaded = true;
        this.set(new Map(books.map((book) => [book.id, book])));
      },
      (error: unknown) => {
        this.loading = null;
        throw error;
      },
    );
    return this.loading;
  }

  /**
   * Applies `edit` to a copy of the books once they are loaded and every earlier edit has settled, and writes the copy
   * when it differs, then keeps it. Resolves with what `edit` returned; rejects, keeping the books as they were, when
   * they could not be written.
   */
  async edit<T>(edit: (books: BookMap) => T): Promise<T> {
    await this.load();
    return this.writes.run(async () => {
      stopIfUnloaded(this.running);
      const draft: BookMap = new Map(this.books);
      const result = edit(draft);
      if (!sameBooks(draft, this.books)) {
        await this.write(draft);
        this.set(draft);
      }
      return result;
    });
  }

  /** Resolves once every write queued so far has settled. */
  idle(): Promise<void> {
    return this.writes.idle();
  }

  private set(books: ReadonlyMap<string, BookAsset>): void {
    this.books = books;
    this.snapshot = [...books.values()];
    for (const listener of [...this.listeners]) listener();
  }

  /**
   * Reads the books file. What can go wrong falls in two classes (`tests/unit/books/bookStoreFaults.test.ts` fails each
   * call):
   * - The file could not be reached (`exists`, `read` or the copy aside failed, as while a sync tool or a virus scanner
   *   holds it): the error is thrown, so nothing is copied or written and the next `load` reads again.
   * - It was reached and holds no books file (no JSON, cut off, empty, another shape), or entries that are no book: a
   *   copy is kept aside, and the store goes on with the books it could read. A newer format is never written over.
   */
  private async read(): Promise<readonly BookAsset[]> {
    const { files } = this;
    // A write stopped between removing the file and renaming its successor left only the successor. The file is looked
    // for again after it: a write of another Atlas (one unloading) may have renamed the successor between the two looks.
    let path: string | null = null;
    for (const candidate of [BOOKS_FILE, BOOKS_TEMPORARY_FILE, BOOKS_FILE]) {
      if (await files.exists(candidate)) {
        path = candidate;
        break;
      }
    }
    if (!path) return NO_BOOKS;
    const text = readBooksText(await files.read(path));
    if (text.kind === 'unusable' || (text.partial && !text.newer)) {
      stopIfUnloaded(this.running);
      // Providers hand their books in again; the user's names and tags are what the copy keeps.
      const copy = await preserveUnreadableMetadata(files, path);
      console.error(`[Atlas] The books file could not all be read; it is kept as ${copy}`, text.kind === 'unusable' ? text.error : 'entries that are no book');
    }
    if (text.kind === 'unusable') return NO_BOOKS;
    this.readOnly = text.newer;
    return text.books;
  }

  /**
   * Writes the books through the temporary file, so that the disk holds, after every step, the books held before or
   * those written (`tests/unit/books/bookStoreFaults.test.ts` fails every step). Rejects where the next start would read
   * the books held before; resolves once it would read those written, which it does from the temporary file alone as
   * soon as the old file is removed, so a rename that fails then is no failure of the write.
   */
  private async write(books: ReadonlyMap<string, BookAsset>): Promise<void> {
    if (this.readOnly) return;
    const { files } = this;
    const folder = BOOKS_FILE.slice(0, BOOKS_FILE.lastIndexOf('/'));
    if (!(await files.exists(folder))) await files.mkdir(folder);
    let present = await files.exists(BOOKS_FILE);
    // A temporary file standing alone holds the books held: it becomes the file before the temporary one is written over.
    if (!present && (await files.exists(BOOKS_TEMPORARY_FILE))) {
      await files.rename(BOOKS_TEMPORARY_FILE, BOOKS_FILE);
      present = true;
    }
    stopIfUnloaded(this.running);
    await files.write(BOOKS_TEMPORARY_FILE, serializeBooks(books.values()));
    if (present) await files.remove(BOOKS_FILE);
    await files.rename(BOOKS_TEMPORARY_FILE, BOOKS_FILE).catch(async (error: unknown) => {
      // Another writer placed the file or took the temporary one: the next start would not read these books. A look
      // that fails finds neither; the written temporary file stood alone once the file was removed.
      if ((await files.exists(BOOKS_FILE).catch(() => false)) || !(await files.exists(BOOKS_TEMPORARY_FILE).catch(() => true))) throw error;
      console.error('[Atlas] The books are written to the temporary books file, which the next write renames', error);
    });
  }
}

function sameBooks(a: ReadonlyMap<string, BookAsset>, b: ReadonlyMap<string, BookAsset>): boolean {
  if (a.size !== b.size) return false;
  for (const [id, book] of a) if (b.get(id) !== book) return false;
  return true;
}
