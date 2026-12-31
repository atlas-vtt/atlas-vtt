import { TFile, type App, type Notice, type Plugin } from 'obsidian';
import type { AtlasSource, AtlasWatch } from '../atlas/atlas';
import { AtlasBookNames } from '../atlas/atlasBookNames';
import { collectionName } from '../atlas/atlasLibrary';
import { t } from '../i18n';
import { BookAdds } from '../library/bookAdds';
import type { BookLibrary } from '../library/BookLibrary';
import { titleOf, type BookPdf } from '../library/libraryModel';
import type { Covers } from '../library/covers';
import type { BookSession } from '../book/BookSession';
import type { BookSessions, ProbeAdd } from '../book/BookSessions';
import type { BookSource } from '../book/bookSource';
import { parseBookSubpath } from '../read/readerLinks';
import type { BookPlace } from '../read/readerTypes';
import { PanelLayers } from '../panels/PanelLayers';
import { BookOverlay } from './BookOverlay';
import { openModal } from './overAtlas';
import { pickBookPdf, revealInVault } from './bookPdf';
import type { ImporterSettings } from './importerSettings';
import { isPdfFile, PdfPicker } from './pdfPicker';
import { PdfSources, vaultPdfInput } from './pdfSources';
import type { Ticket } from '../book/BookLives';
import type { PdfFileInput } from '../worker/protocol';
import { extractsIn } from './extracts';
import type { Rect } from '../panels/panelGeometry';
import { addPdf, type AddedAs, type AddedPdf } from './bookAdding';
import { copyIntoVault } from '../library/vaultCopy';
import { collectionBooksFolder } from '../atlas/atlasFolders';
import { unaddedText } from './unopenedText';
import { showNotice } from '../ui/notice/notices';

/** A PDF is looked at this long before a message says so. */
const PROBE_NOTICE_MS = 400;

/** What the importer is made of, besides its plugin. */
export interface ImporterParts {
  readonly sessions: BookSessions;
  readonly settings: ImporterSettings;
  readonly library: BookLibrary;
  readonly covers: Covers;
  /** Atlas as it is now: where the books are shown, and why there is none. */
  readonly atlas: AtlasSource & Pick<AtlasWatch, 'absence'>;
  /** Starts an idle PDF worker ahead of an open when the user opens the library or picker. */
  readonly warmWorkers?: () => void;
  /** Resolves once Atlas holds what the library holds now (`BookSync.idle`); at once where nothing says. */
  readonly handedIn?: () => Promise<void>;
  /** The user's choice of a vault folder to watch for PDFs, made over Atlas's asset manager for the collection shown. */
  readonly watchFolder?: (collectionId: string) => void;
}

/**
 * The importer's ways in (plan §8.1), shared by the commands, the ribbon, the file menu, the
 * resume pill and Atlas's asset manager: open a PDF as a book, show the books on Atlas's Books tab,
 * or bring a book forward. A book is shown in its panel over the Atlas view; a book added on
 * Atlas's Books tab is read there and shows there.
 */
export class Importer {
  /** The importer's own settings, which hold for every book. */
  readonly settings: ImporterSettings;
  readonly sessions: BookSessions;
  readonly library: BookLibrary;
  readonly covers: Covers;
  /** The books in their panels over the Atlas view. */
  readonly bookOverlay: BookOverlay;
  /** The PDFs being added, which Atlas's Books tab shows until each is a book. */
  readonly adds = new BookAdds();
  /** The names Atlas's library shows for the books, which the user may have given them there (`BookSync` keeps them). */
  readonly atlasNames = new AtlasBookNames();
  private readonly atlas: ImporterParts['atlas'];
  private readonly warmWorkers: (() => void) | null;
  private readonly ways: Pick<ImporterParts, 'handedIn' | 'watchFolder'>;
  private readonly opening = new Map<string, Promise<BookSession | null>>();
  /** Where each book's PDF is read from now, which every opening asks. */
  private readonly pdfs: PdfSources;

  constructor(private readonly plugin: Plugin, parts: ImporterParts) {
    this.sessions = parts.sessions;
    this.library = parts.library;
    this.pdfs = new PdfSources(plugin.app, parts.library, parts.sessions);
    this.covers = parts.covers;
    this.atlas = parts.atlas;
    this.warmWorkers = parts.warmWorkers ?? null;
    this.ways = parts;
    this.settings = parts.settings;
    this.bookOverlay = new BookOverlay(plugin.app, this, new PanelLayers(plugin.app, () => this.atlas.getSnapshot(), () => this.atlasNames.ask()));
  }

  get app(): App {
    return this.plugin.app;
  }

  /** The PDF picker. */
  pickPdf(): void {
    if (!this.canShowBooks()) return;
    this.warmWorkers?.();
    openModal(new PdfPicker(this.app, (file) => void this.openVaultPdf(file), (file) => void this.openFiles([file])));
  }

  /** A vault PDF, as its book. */
  async openVaultPdf(file: TFile): Promise<void> {
    if (!this.canShowBooks()) return;
    const scanned = this.pdfs.heldAt(file.path);
    if (scanned) return this.showBook(scanned.sha256);
    await this.openScan(file.name, { kind: 'vault', path: file.path }, () => this.readPdf(file));
  }

  /** PDFs from outside the vault (a drop, the file dialog), each as its book. */
  async openFiles(files: readonly File[]): Promise<void> {
    if (!this.canShowBooks()) return;
    for (const file of files) {
      if (!isPdfFile(file)) {
        showNotice(t('entry.notPdf', { file: file.name }));
        continue;
      }
      await this.openScan(file.name, { kind: 'file', name: file.name }, () => Promise.resolve(file), file);
    }
  }

  /**
   * Use the live job or open the book's PDF where the library finds it.
   * Each part runs in the book's life under one ticket: a forget asked for meanwhile drops what is left.
   */
  openBook(sha256: string): Promise<BookSession | null> {
    const live = this.sessions.forBook(sha256);
    if (live) return Promise.resolve(live);
    const running = this.opening.get(sha256);
    if (running) return running;
    const ticket = this.sessions.lives.ticket();
    let unreadable = false;
    const probe = (place: BookPdf | null): Promise<BookSession | null> => {
      const file = place?.kind === 'vault' ? this.app.vault.getFileByPath(place.path) : null;
      if (!file) return Promise.resolve(null);
      const reader = this.pdfs.reader(() => this.readPdf(file));
      reader.of(sha256);
      return this.sessions.probe(file.name, { kind: 'vault', path: file.path }, reader.read, sha256, ticket, { collectionId: null, unavailable: () => { unreadable = true; } });
    };
    const opened: Promise<BookSession | null> = this.library.whereIs(sha256, ticket).then(async (place) => {
      const job = await probe(place);
      if (job || place?.kind !== 'vault' || (unreadable && this.app.vault.getFileByPath(place.path))) return job;
      // Another PDF lies where the book's was: the book's is looked for again.
      const again = await this.library.lookAgain(sha256, ticket);
      return again?.kind === 'vault' && again.path !== place.path ? probe(again) : null;
    }).finally(() => {
      if (this.opening.get(sha256) === opened) this.opening.delete(sha256);
    });
    this.opening.set(sha256, opened);
    return opened;
  }

  /** Asks for a book's PDF, which must have its hash, and shows the book with it. */
  findPdf(book: { readonly sha256: string; readonly title: string }): void {
    pickBookPdf(this.app, book, {
      vault: (file) => {
        const ticket = this.sessions.lives.ticket();
        void this.library.found(book.sha256, file.path, ticket).then((taken) => (taken && !this.sessions.lives.forgottenSince(book.sha256, ticket) ? this.showBook(book.sha256) : undefined));
      },
      computer: (file) => void this.openFiles([file]),
    });
  }

  revealPdf(path: string): void {
    revealInVault(this.app, path).catch((error: unknown) => console.error('[Atlas Books] The PDF could not be shown in the vault', error));
  }

  /** The book of a job of this session, in its panel. */
  async open(sessionId: string): Promise<void> {
    const scan = this.sessions.get(sessionId);
    if (scan) await this.showBook(scan.sha256);
  }

  /** The books, on the Books tab of Atlas's asset manager; without an Atlas of the API the importer is built for, a notice says to update it. */
  openBooks(): void {
    const atlas = this.atlas.getSnapshot();
    if (atlas?.books && atlas.assetManager) {
      this.warmWorkers?.();
      atlas.assetManager.openBooks();
    } else this.atlasNeeded();
  }

  /**
   * A PDF added on Atlas's Books tab: its book is kept for `collectionId`. The picker stands over the asset manager,
   * which stays open, and offers a folder to watch for the collection too where the importer watches folders.
   */
  addToAtlas(collectionId: string): void {
    this.warmWorkers?.();
    const { watchFolder } = this.ways;
    openModal(new PdfPicker(this.app, (file) => void this.addBook(file, collectionId), (file) => void this.addBook(file, collectionId), watchFolder && (() => watchFolder(collectionId))), true);
  }

  /**
   * A PDF of the vault or the computer, as a book of `collectionId` (`addPdf`): listed at once as being added, added
   * after the adds asked for before it, and not opened; nothing is read for statblocks until the user asks.
   */
  async addBook(source: TFile | File, collectionId: string): Promise<void> {
    if (!(source instanceof TFile) && !isPdfFile(source)) showNotice(unaddedText(source.name, { kind: 'not-pdf' }));
    else await this.added(source instanceof TFile ? { source, collectionId } : { source, collectionId }, false);
  }

  /** A PDF of a watched folder, as a book of `collectionId`, else of Atlas's default collection; a book held already stays where it is. */
  addWatched(file: TFile, collectionId: string | null): Promise<AddedAs> {
    return this.added({ source: file, collectionId: collectionId ?? this.atlas.getSnapshot()?.tokens?.defaultCollection() ?? null }, true);
  }

  /**
   * Forgets the book, which the user deleted in Atlas: it closes, and every file the importer kept of it goes. Its notes
   * and tokens stay, and its PDF too, which Atlas trashes itself where the user asked. An opening of it under way comes
   * back to nothing (`BookSessions.forget`), so the book opened again starts anew.
   */
  async forgetBook(sha256: string): Promise<void> {
    this.bookOverlay.close(sha256);
    this.opening.delete(sha256);
    await this.library.forget(sha256);
  }

  /** Jobs shown now: the books in panels. */
  openSessionIds(): Set<string> {
    return new Set(this.bookOverlay.booksOpen.flatMap((sha256) => this.sessions.forBook(sha256)?.sessionId ?? []));
  }

  /** Shows the book in its panel over the Atlas view, flying in `from` its cover on Atlas's Books tab where given. */
  async showBook(sha256: string, from: Rect | null = null): Promise<void> {
    if (!this.canShowBooks()) return;
    this.library.worked(sha256);
    return this.bookOverlay.show(sha256, null, from);
  }

  /** Shows the book in its panel at a place, or the one a link names (its part after `#`), in Read. */
  async openAt(sha256: string, at: string | BookPlace): Promise<void> {
    if (!this.canShowBooks()) return;
    this.library.worked(sha256);
    return this.bookOverlay.show(sha256, typeof at === 'string' ? parseBookSubpath(at) : at);
  }

  /**
   * Looks at a PDF no job knows: one with pages gets a job and is shown as a book, one that cannot be opened is said
   * to be (`BookSessions.probe`). A look that takes a moment says what it is doing.
   */
  private async openScan(fileName: string, source: BookSource, file: () => Promise<PdfFileInput | null>, handed: File | null = null): Promise<void> {
    const shown: { notice: Notice | null } = { notice: null };
    const timer = window.setTimeout(() => {
      shown.notice = showNotice(t('scan.opening', { file: fileName }), 0);
    }, PROBE_NOTICE_MS);
    try {
      const ticket = this.sessions.lives.ticket();
      const job = await this.probeFollowing(fileName, source, file, ticket);
      // A book forgotten since the user opened it is not shown.
      if (!job || this.sessions.get(job.sessionId) !== job || this.sessions.lives.forgottenSince(job.sha256, ticket)) return;
      if (handed) this.pdfs.handed(job.sha256, handed);
      if (extractsIn(job) && !job.extractable) showNotice(t('reader.noExtraction.notice', { file: fileName }));
      await this.showBook(job.sha256);
    } finally {
      window.clearTimeout(timer);
      shown.notice?.hide();
    }
  }

  /**
   * Whether a book can be shown, in a panel over Atlas's view; else a notice says so. Asked before a PDF is looked at:
   * looking starts a worker and writes the book's files.
   */
  private canShowBooks(): boolean {
    if (this.atlas.getSnapshot()?.views) return true;
    this.atlasNeeded();
    return false;
  }

  /** Says what to do for an Atlas the importer can work in: install or enable it, update it, or update the importer. */
  private atlasNeeded(): void {
    const absence = this.atlas.absence();
    showNotice(t(extractsIn(this.sessions) ? `atlas.${absence}` : `tokens.atlas.${absence}`));
  }

  /** Looks at a PDF read by `file` first, whose job reads its book's PDF where the library has it from then on (`PdfSources`). */
  private async probeFollowing(fileName: string, source: BookSource, file: () => Promise<PdfFileInput | null>, ticket: Ticket, add: ProbeAdd | null = null): Promise<BookSession | null> {
    const reader = this.pdfs.reader(file);
    const job = await this.sessions.probe(fileName, source, reader.read, null, ticket, add);
    if (job) reader.of(job.sha256);
    return job;
  }

  private added(pdf: AddedPdf, watched: boolean): Promise<AddedAs> {
    const { source, collectionId } = pdf;
    const name = titleOf(source.name, source instanceof TFile ? source.path : null);
    const ticket = this.sessions.lives.ticket();
    return this.adds.add(name, collectionId, (steps) => addPdf({
      library: this.library,
      sessions: this.sessions,
      covers: this.covers,
      probe: async (pdf, ticket, add) => this.pdfs.heldAt(pdf.path) ?? this.probeFollowing(pdf.name, { kind: 'vault', path: pdf.path }, () => this.readPdf(pdf), ticket, add),
      keep: (file, collection, copied) => copyIntoVault(this.app, file, collectionBooksFolder(collection), copied, (sha256) => this.pdfs.vaultFileOf(sha256)),
      collectionName: (id) => collectionName(this.atlas.getSnapshot()?.tokens ?? null, id) ?? id,
      handedIn: () => this.ways.handedIn?.() ?? Promise.resolve(),
      opened: (sha256) => this.bookOverlay.rests.opened(sha256),
    }, { ...pdf, ticket, watched }, steps)).then((outcome) => outcome ?? 'none');
  }

  private readPdf(file: TFile): Promise<PdfFileInput> {
    return vaultPdfInput(this.app, file);
  }
}
