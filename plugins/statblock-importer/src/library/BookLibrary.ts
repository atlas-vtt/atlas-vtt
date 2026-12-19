import type { BookSession } from '../book/BookSession';
import type { BookLives, Ticket } from '../book/BookLives';
import type { BookSessions } from '../book/BookSessions';
import type { BookStore } from '../store/bookStore';
import { COVER_WIDTH, type Covers } from './covers';
import { alignCollection, followDraft } from './draftCollection';
import { workOf } from '../book/bookWork';
import { DraftMoves } from './draftMoves';
import { libraryBooks, liveOf, type BookPdf, type LibraryBook } from './libraryModel';
import type { LibraryVault } from './libraryVault';
import { PdfPlaces } from './pdfPlaces';
import { isMarked } from '../read/readerFiles';

/**
 * The library as one store: the books' entries, the jobs of this session followed as they read and change their
 * books, where each book's PDF lies (`PdfPlaces`), and the covers, drawn for every book that lacks one. Views follow
 * `subscribe` and `getSnapshot`; the list is worked out again only when it is looked at. What changes what exists of a
 * book runs in the book's life (`BookLives`).
 */

export interface BookLibraryDeps {
  readonly books: BookStore;
  readonly covers: Covers;
  readonly sessions: BookSessions;
  /** Called once the library is first looked at: the vault's file events are only followed from then on. */
  readonly vault: () => LibraryVault;
  /** Page 1 of a vault PDF no job holds, drawn as a cover. */
  readonly coverOf: (sha256: string, data: ArrayBuffer) => Promise<ArrayBuffer>;
}

export interface LibrarySnapshot {
  /** The entries have been read. */
  readonly loaded: boolean;
  readonly books: readonly LibraryBook[];
}

export class BookLibrary {
  private readonly places: PdfPlaces;
  private readonly followed = new Map<BookSession, () => void>();
  private readonly listeners = new Set<() => void>();
  private readonly choices = new Set<(sha256: string) => void>();
  private readonly forgetting = new Set<(path: string, sha256: string) => void>();
  private readonly offs: (() => void)[] = [];
  private following = false;
  private readonly moves: DraftMoves;
  private loading: Promise<void> | null = null;
  private loaded = false;
  private snapshot: LibrarySnapshot = { loaded: false, books: [] };
  private dirty = true;

  constructor(private readonly deps: BookLibraryDeps) {
    const { books, covers, sessions, coverOf } = deps;
    this.places = new PdfPlaces({ books, covers, sessions, coverOf, held: (sha256) => this.held(sha256), changed: () => this.changed() });
    this.moves = new DraftMoves(books, sessions, (sha256) => this.lives.isForgetting(sha256));
    this.offs.push(sessions.subscribe(() => this.followJobs()), covers.subscribe(() => this.changed()), books.subscribe(() => this.changed()));
    this.followJobs();
  }

  private get lives(): BookLives {
    return this.deps.sessions.lives;
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    void this.load();
    return () => this.listeners.delete(listener);
  };

  readonly getSnapshot = (): LibrarySnapshot => {
    if (this.dirty) {
      const entries = new Map([...this.deps.books.getSnapshot()].filter(([sha256]) => !this.lives.isForgetting(sha256)));
      const live = this.deps.sessions.all().filter((job) => !this.lives.isForgetting(job.sha256)).map(liveOf);
      this.snapshot = { loaded: this.loaded, books: libraryBooks({ entries, live, places: this.places.all(), covers: this.deps.covers.getSnapshot() }) };
      this.dirty = false;
    }
    return this.snapshot;
  };

  /** Reads the entries and the covers once; later calls wait for the same reading. */
  load(): Promise<void> {
    this.loading ??= this.readFolders().catch((error: unknown) => {
      console.error('[Atlas Statblock Importer] The library could not be read', error);
      // Not shown as read while its entries are unread, or Atlas would be told it holds no book; read again when next looked at.
      if (!this.loaded) this.loading = null;
    });
    return this.loading;
  }

  /** Where the book's PDF is, once the library knows; a PDF still looked for is waited for. Part of the operation `ticket` was taken for. */
  async whereIs(sha256: string, ticket: Ticket = this.lives.ticket()): Promise<BookPdf | null> {
    await this.load();
    return this.places.whereIs(sha256, ticket);
  }

  /** The book's PDF was not the one at its place: it is looked for again by its hash. */
  lookAgain(sha256: string, ticket: Ticket = this.lives.ticket()): Promise<BookPdf | null> {
    return this.places.lookAgain(sha256, ticket);
  }

  /** The book's PDF lies at `path` (a vault PDF the user picked has its hash); resolves whether the book took it: a forgotten book stays so. */
  /** The user handed in the book's PDF from outside the vault, which has none: the book is held from there in this session. */
  heldOutside(sha256: string): void {
    this.places.heldOutside(sha256);
  }

  found(sha256: string, path: string, ticket: Ticket = this.lives.ticket()): Promise<boolean> {
    return this.places.found(sha256, path, ticket);
  }

  /**
   * Forgets the book: it leaves the list at once; in its life, after what of it runs and in place of what waits, its job
   * ends and every file of it goes. Nothing of the vault is touched.
   */
  forget(sha256: string): Promise<void> {
    const pdf = this.getSnapshot().books.find((book) => book.sha256 === sha256)?.pdf;
    if (pdf?.kind === 'vault') for (const listener of [...this.forgetting]) listener(pdf.path, sha256);
    const forgotten = this.lives.forget(sha256, async (hold) => {
      this.places.forgotten(sha256);
      this.deps.covers.forgotten(sha256);
      this.moves.forgotten(sha256);
      this.changed();
      try {
        await hold(this.deps.sessions.forget(sha256));
        await hold(this.deps.books.forget(sha256));
      } catch (error: unknown) {
        console.error('[Atlas Statblock Importer] The book could not be forgotten whole', error);
      }
    });
    this.changed();
    return forgotten.finally(() => this.changed());
  }

  /** The book was opened: it counts as worked on now, as a book whose job is already held starts no new one, and is new no more. */
  worked(sha256: string): void {
    void this.deps.books.worked(sha256);
    void this.deps.books.opened(sha256);
  }

  /** The book is in `collectionId` now (added there, or moved there in Atlas); a job's draft takes it, so its next import goes there. */
  async place(sha256: string, collectionId: string): Promise<void> {
    await this.deps.books.place(sha256, collectionId);
    const job = this.deps.sessions.forBook(sha256);
    const work = job && workOf(job);
    if (work) alignCollection(this.deps.books, sha256, work, null);
  }

  /** The user put the book in `collectionId` in the importer (added it to that collection): placed there, and told as a choice though its entry named it already. */
  async choose(sha256: string, collectionId: string): Promise<void> {
    await this.place(sha256, collectionId);
    for (const listener of [...this.choices]) listener(sha256);
  }

  /** Calls `listener` with each book the user put in a collection (`choose`). */
  readonly onChoice = (listener: (sha256: string) => void): (() => void) => {
    this.choices.add(listener);
    return () => this.choices.delete(listener);
  };

  /** The vault paths where a book's PDF lies, or last lay as far as its entry says. */
  pdfPaths(): ReadonlySet<string> {
    const paths = new Set<string>();
    for (const book of this.getSnapshot().books) if (book.pdf.kind === 'vault') paths.add(book.pdf.path);
    for (const entry of this.deps.books.getSnapshot().values()) if (entry.pdf.vaultPath) paths.add(entry.pdf.vaultPath);
    return paths;
  }

  /** Calls `listener` with the vault path of each book's PDF as the book is forgotten, where its PDF lies in the vault, and the book's hash. */
  readonly onForget = (listener: (path: string, sha256: string) => void): (() => void) => {
    this.forgetting.add(listener);
    return () => this.forgetting.delete(listener);
  };

  /**
   * The book whose PDF is missing and last lay at `linkpath`, where a link finds no file: at that vault path, or at that
   * file name alone (a link by its shortest path) where it was one such book's only.
   */
  lostAt(linkpath: string): string | null {
    if (!/\.pdf$/i.test(linkpath)) return null;
    const alone = !linkpath.includes('/');
    const lost = this.getSnapshot().books.filter((book) => {
      const path = book.pdf.kind === 'missing' ? this.deps.books.entry(book.sha256)?.pdf.vaultPath : null;
      return path === linkpath || (alone && path?.slice(path.lastIndexOf('/') + 1) === linkpath);
    });
    return lost.length === 1 ? lost[0]?.sha256 ?? null : null;
  }

  /** A file or folder moved in the vault: every book whose draft records it follows. */
  moved(from: string, to: string): Promise<void> {
    return this.moves.moved(from, to);
  }

  /** Writes any deferred catalogue update now, such as when a book panel closes. */
  flush(): Promise<void> {
    return this.deps.books.flush();
  }

  /**
   * The importer unloads: no move is taken from now on. The store closes once the books' jobs have written what they
   * hold (`jobsEnded`) and the move under way is written, so the entries agree with the books' files; resolves then.
   */
  dispose(jobsEnded: Promise<void>): Promise<void> {
    const closed = this.deps.books.close(Promise.all([jobsEnded, this.moves.dispose()]));
    this.deps.covers.dispose();
    for (const off of [...this.offs, ...this.followed.values()]) off();
    this.offs.length = 0;
    this.followed.clear();
    this.listeners.clear();
    this.choices.clear();
    this.forgetting.clear();
    return closed;
  }

  private held(sha256: string): boolean {
    return this.deps.books.entry(sha256) !== null && !this.lives.isForgetting(sha256);
  }

  private async readFolders(): Promise<void> {
    const { books, covers, sessions } = this.deps;
    if (!this.following) {
      this.following = true;
      this.offs.push(this.places.follow(this.deps.vault()));
    }
    const [read] = await Promise.all([books.load(), covers.load().catch((error: unknown) => console.error('[Atlas Statblock Importer] The covers could not be read', error))]);
    if (!read) throw new Error('The books could not be read.');
    await this.dropUnkept();
    this.loaded = true;
    this.changed();
    await this.pruneCovers();
    const away = [...books.getSnapshot().values()].map((entry) => entry.pdf).filter((pdf) => !sessions.forBook(pdf.sha256));
    void this.places.placeAll(away);
  }

  /**
   * Books opened from outside the vault in an earlier session, never read for anything and never marked: the vault never
   * held their PDF and none was added on purpose, so no book of them is kept. One read, worked on in a draft, or with a
   * bookmark or highlight stays, shown missing until its PDF is found.
   */
  private async dropUnkept(): Promise<void> {
    const { books, sessions } = this.deps;
    const glanced = [...books.getSnapshot().values()].filter((entry) => entry.pdf.vaultPath === null && entry.progress.kind === 'unread' && !sessions.forBook(entry.pdf.sha256));
    await Promise.all(glanced.map(async ({ pdf: { sha256 } }) => {
      if (!(await isMarked(books, sha256))) await books.forget(sha256);
    }));
  }

  /** Covers no book holds any more (a book forgotten elsewhere), each removed in its book's life. */
  private async pruneCovers(): Promise<void> {
    for (const sha256 of this.deps.covers.getSnapshot()) {
      await this.lives.run(sha256, this.lives.ticket(), async (hold) => {
        if (this.deps.books.entry(sha256) || this.deps.sessions.forBook(sha256)) return;
        await hold(this.deps.covers.remove(sha256).catch(() => undefined));
      }, () => undefined);
    }
  }

  /** Follows the jobs of this session: each one's status and Draft as they change, and its cover drawn from its open PDF. */
  private followJobs(): void {
    const jobs = new Set(this.deps.sessions.all());
    for (const [job, off] of this.followed) {
      if (jobs.has(job)) continue;
      off();
      this.followed.delete(job);
      this.moves.ended(job.sha256);
    }
    for (const job of jobs) {
      if (this.followed.has(job)) continue;
      this.deps.covers.make(job.sha256, () => job.document.pagePicture(0, COVER_WIDTH));
      const opened = workOf(job);
      let drafts: (() => void) | null = opened && followDraft(this.deps.books, job.sha256, opened);
      const status = job.subscribe(() => {
        const work = workOf(job);
        if (!drafts && work) drafts = followDraft(this.deps.books, job.sha256, work);
        void this.deps.books.worked(job.sha256);
        this.changed();
      });
      this.followed.set(job, () => {
        status();
        drafts?.();
      });
    }
    this.changed();
  }

  private changed(): void {
    this.dirty = true;
    for (const listener of this.listeners) listener();
  }
}
