import { vi } from 'vitest';
import { booksOf } from '../../src/atlas/atlasBooks';
import { tokenLibraryOf } from '../../src/atlas/atlasLibrary';
import { viewsOf } from '../../src/atlas/atlasViews';
import { PROVIDER_ID } from '../../src/atlas/bookProvider';
import { BookStore } from '../../src/store/bookStore';
import { pdfVault } from '../library/librarySupport';
import { book } from '../scanJob/bookSaveSupport';
import { atlasWith, memoryAdapter } from '../scanJob/scanFixtures';
import { atlasSource, PLUGIN_DIR } from '../scanJob/scanJobFixtures';
import { atlasDisk, atlasStandIn, type AtlasStandIn } from '../support/atlasApi';
import { GENERIC_ROLES } from '../support/atlasStandInLibrary';
import { bytes, importerRig, pdfApp, pdfWorkers, vaultFile, PAGES, type ImporterRig } from '../support/importerRig';
import { SyncModel } from './syncModel';

// The book sync between the real importer (its store, library, sessions and ways in) and Atlas, as a world a test
// drives step by step: Atlas loaded and unloaded on one vault, its collections read late, renamed and deleted, and a user
// acting on both sides, while every await of Atlas answers only when the world says so, in any order.

export const BOOKS = ['a', 'b', 'c'].map((letter) => letter.repeat(64));
export const DEFAULT = 'c1';
export const COVERS = `${PLUGIN_DIR}/covers`;
export const pathOf = (sha256: string): string => `Books/Book ${sha256.slice(0, 1).toUpperCase()}.pdf`;
export const titleOf = (sha256: string): string => `Book ${sha256.slice(0, 1).toUpperCase()}`;

/** Flushes every promise the last step set going, as far as each gets before its next await of Atlas. */
export const flush = (): Promise<void> => new Promise((resolve) => { setImmediate(resolve); });

interface Waiting {
  /** The Atlas whose await it is; `null` for a write of the importer's own. */
  readonly atlas: AtlasStandIn | null;
  readonly answer: () => void;
}

export class SyncWorld {
  readonly disk = atlasDisk();
  readonly source = atlasSource();
  readonly model = new SyncModel(DEFAULT);
  readonly rig: ImporterRig;
  readonly store: BookStore;
  /** Atlas's awaits waiting for their answer; those of an Atlas that went silently answer last. */
  readonly waiting: Waiting[] = [];
  readonly late: Waiting[] = [];
  atlas: AtlasStandIn | null = null;
  started: (() => void) | null = null;
  /** Calls the sync made of an Atlas's books. */
  calls = 0;
  /** What the sync did that it must never do, in words, as it did it. */
  readonly faults: string[] = [];
  /** What an earlier session left in the importer's folder, written before the world starts. */
  private readonly earlier: BookStore;
  private opened: () => void = () => undefined;
  private readonly reading = new Promise<void>((resolve) => { this.opened = resolve; });
  private readonly renames = new Map<string, string>();
  /** What the user did on Atlas's Books tab that Atlas has not finished. */
  private acting = 0;

  /** Atlas finishing what the user did, counted while it runs. */
  private act<T>(work: Promise<T> | undefined): Promise<T | undefined> {
    this.acting += 1;
    return Promise.resolve(work).finally(() => { this.acting -= 1; });
  }
  private loaded = false;

  constructor() {
    this.disk.collections.splice(1, 0, Object.freeze({ id: 'c2', name: 'Witchwood', systemId: null, statblockRoles: GENERIC_ROLES }));
    const adapter = memoryAdapter();
    // The importer's folder is read only once the world lets it: its library reads late, as on a slow disk.
    // Each write or removal in it waits, as an await of Atlas does, for the world to answer it.
    const writes = new Set(['write', 'writeBinary', 'remove', 'rename']);
    const gated = Object.fromEntries(Object.entries(adapter).map(([key, value]) => [key, typeof value === 'function' ? (...args: unknown[]) => {
      if (key === 'getResourcePath') return Reflect.apply(value, adapter, args);
      const turn = writes.has(key) ? this.reading.then(() => new Promise<void>((resolve) => { this.waiting.push({ atlas: null, answer: resolve }); })) : this.reading;
      return turn.then(() => Reflect.apply(value, adapter, args));
    } : value]));
    this.store = new BookStore(gated as unknown as typeof adapter, PLUGIN_DIR);
    this.earlier = new BookStore(adapter, PLUGIN_DIR);
    const pdfs = new Map(BOOKS.map((sha256) => [pathOf(sha256), sha256]));
    const app = pdfApp(pdfs, async (path) => bytes(pdfs.get(path) ?? ''));
    const vault = pdfVault(Object.fromEntries(pdfs));
    this.rig = importerRig({ app, store: this.store, workers: pdfWorkers((_sha256, answer) => answer()), vault, atlas: this.source, stampOf: () => null });
  }

  /** What the importer (`here`, 'none' for nothing) and Atlas's books file (`there`) held of a book from an earlier session. */
  async had(sha256: string, here: string | null | 'none', there: string | null, foreign = false): Promise<void> {
    if (here !== 'none') await this.earlier.drafts.write({ ...book(), collectionId: here, pdf: { ...book().pdf, sha256, fileName: `${titleOf(sha256)}.pdf`, vaultPath: pathOf(sha256), pageCount: PAGES } });
    if (there === null) return this.model.had(sha256, here, there);
    // As Atlas wrote it: in its collection, found again by the collection's uid.
    this.disk.books.held.set(sha256, { id: sha256, name: titleOf(sha256), collectionId: there, tags: [], coverPath: null, pdfPath: pathOf(sha256), provider: foreign ? `${PROVIDER_ID}-old` : PROVIDER_ID });
    this.disk.books.uids.set(sha256, there);
    this.model.had(sha256, here, there);
  }

  /** The importer's folder can be read from now on. */
  loadFolder(): void {
    this.loaded = true;
    this.opened();
  }

  get folderRead(): boolean {
    return this.loaded;
  }

  loadAtlas(): void {
    if (this.atlas) return;
    const stand = atlasStandIn({ disk: this.disk, turn: () => new Promise<void>((resolve) => { this.waiting.push({ atlas: stand, answer: resolve }); }) });
    this.atlas = stand;
    const api = this.counted(stand);
    this.source.set(atlasWith({ books: booksOf(api as never), tokens: tokenLibraryOf(api as never), views: viewsOf({ views: { overlayHost: async () => null } } as never) }));
  }

  /**
   * Atlas unloads; where `silent`, the awaits it left waiting answer only after everything else. Not while it finishes
   * what the user did on its Books tab: an Atlas unloading then may keep the user's act and tell its provider nothing.
   */
  unloadAtlas(silent: boolean): void {
    const gone = this.atlas;
    if (!gone || this.acting > 0) return;
    gone.unload();
    this.atlas = null;
    this.source.set(null);
    if (!silent) return;
    this.late.push(...this.waiting.filter((each) => each.atlas === gone));
    this.waiting.splice(0, this.waiting.length, ...this.waiting.filter((each) => each.atlas !== gone));
  }

  /** The `at`-th await waiting gets its answer. */
  answer(at: number): void {
    const [turn] = this.waiting.splice(at % Math.max(1, this.waiting.length), 1);
    turn?.answer();
  }

  /** Atlas's collections on its disk now, in order. */
  collections(): string[] {
    return this.disk.collections.map((collection) => collection.id);
  }

  /** Whether Atlas has read its collections, so the user sees them. */
  shown(collectionId: string): boolean {
    return this.atlas?.library.collections().some((collection) => collection.id === collectionId) ?? false;
  }

  /** The user opens a book's PDF from the vault: a new book where the importer holds none. */
  openPdf(sha256: string): void {
    if (!this.atlas || !this.started) return;
    const place = this.atlas.books.held.get(sha256)?.collectionId;
    this.model.opened(sha256, place === undefined ? null : this.named(place));
    void this.rig.importer.openVaultPdf(vaultFile(pathOf(sha256)));
  }

  /**
   * The user drops a book's PDF on a collection of Atlas's Books tab, which hands it to the importer's provider (`drop`
   * runs `Importer.addBook`). The add counts once it is done, unless the book was forgotten since: until then the user may
   * choose another collection, which it then comes after.
   */
  drop(sha256: string, collectionId: string): void {
    if (!this.atlas?.books.provider() || !this.shown(collectionId)) return;
    const place = this.atlas.books.held.get(sha256)?.collectionId;
    const mark = this.model.mark(sha256);
    void this.rig.importer.addBook(vaultFile(pathOf(sha256)), collectionId).then(() => this.model.addedSince(sha256, collectionId, place === undefined ? null : this.named(place), mark));
  }

  /** The user picks a collection for a book the importer shows, as its Import dialog does: another than the one it shows. */
  choose(sha256: string, collectionId: string): void {
    const shown = this.rig.library.getSnapshot().books.find((book) => book.sha256 === sha256);
    if (!this.loaded || !this.model.holds(sha256) || !this.shown(collectionId) || !shown || shown.collectionId === collectionId) return;
    this.model.chose(sha256, collectionId);
    void this.rig.library.place(sha256, collectionId);
  }

  forgetHere(sha256: string): void {
    if (!this.loaded || !this.model.holds(sha256)) return;
    this.model.forgot(sha256);
    void this.rig.importer.forgetBook(sha256);
  }

  /** The importer's books on Atlas's Books tab: one an earlier build handed in under another id is not the user's to act on here. */
  private ours(sha256: string): boolean {
    return this.atlas?.books.held.get(sha256)?.provider === PROVIDER_ID;
  }

  /** The user moves a book on Atlas's Books tab; Atlas finds the collection by its folder, which keeps a rename since. */
  move(sha256: string, collectionId: string): void {
    if (!this.ours(sha256)) return;
    const mark = this.model.mark(sha256);
    void this.act(this.atlas?.books.move(sha256, collectionId)).then((moved) => {
      if (moved) this.model.movedSince(sha256, this.named(collectionId), mark);
    });
  }

  /** The collection's id now, renamed since or not. */
  private named(collectionId: string): string {
    const to = this.renames.get(collectionId);
    return to === undefined ? collectionId : this.named(to);
  }

  forgetThere(sha256: string): void {
    if (this.ours(sha256)) void this.act(this.atlas?.books.forget(sha256));
  }

  deleteCollection(collectionId: string): void {
    const atlas = this.atlas;
    if (!atlas || !this.shown(collectionId) || collectionId === DEFAULT) return;
    // Without a provider the books stay, and Atlas places them in the default collection once one registers.
    if (!atlas.books.provider()) for (const held of atlas.books.held.values()) if (held.collectionId === collectionId) this.model.placed(held.id, DEFAULT);
    void this.act(atlas.books.deleteCollection(collectionId));
  }

  renameCollection(collectionId: string, to: string): void {
    const atlas = this.atlas;
    if (!atlas || !this.shown(collectionId) || collectionId === DEFAULT) return;
    this.renames.set(collectionId, to);
    this.model.renamed(collectionId, to, [...atlas.books.held.values()].filter((held) => held.collectionId === collectionId).map((held) => held.id));
    void this.act(atlas.books.renameCollection(collectionId, to));
  }

  renameBook(sha256: string, name: string): void {
    void this.act(this.atlas?.books.rename(sha256, name));
  }

  touch(sha256: string): void {
    if (this.loaded) this.rig.library.worked(sha256);
  }

  /** Atlas's books API as the sync calls it, every call counted, every forget Atlas tells the provider of heard. */
  private counted(stand: AtlasStandIn): AtlasStandIn['api'] {
    const { books } = stand.api;
    const count = <A extends unknown[], R>(call: (...args: A) => R) => (...args: A): R => {
      this.calls += 1;
      return call(...args);
    };
    const setProvider: typeof books.setProvider = (provider) => books.setProvider({
      ...provider,
      forget: (id) => {
        this.model.forgot(id);
        return provider.forget(id);
      },
    });
    // A hand-in names a collection only where Atlas lists it as it is made: else it names none, and Atlas places the book.
    const upsert: typeof books.upsert = (book) => {
      if (book.collectionId !== null && !stand.library.collections().some((collection) => collection.id === book.collectionId)) this.faults.push(`${titleOf(book.id)} was handed in naming ${book.collectionId}, which Atlas does not list`);
      return books.upsert(book);
    };
    return { ...stand.api, books: { ...books, setProvider, upsert: count(upsert), remove: count(books.remove), list: count(books.list) } };
  }

  /** Runs the fake clock on as far as the next timer. */
  static async tick(): Promise<void> {
    await vi.advanceTimersToNextTimerAsync();
  }
}
