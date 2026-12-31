import type { OcrTextJson } from '../textReader/ocr/ocrText';
import type { App } from 'obsidian';
import { createStore, type StoreApi } from 'zustand/vanilla';
import type { AtlasSource } from '../atlas/atlas';
import type { CutOuts } from '../cutOut/work/CutOuts';
import type { PdfDocument } from '../book/pdfDocument';
import type { BookDraft, Crop, DraftPdf } from '../scanJob/book/bookDraft';
import { watchNotes } from '../scanJob/book/noteWatch';
import { vaultPicture } from '../scanJob/book/pictures';
import { messageOf } from '../scanJob/book/bookSave';
import { ScanBook } from '../scanJob/book/ScanBook';
import { onlyDrawn } from '../scanJob/book/teachMerge';
import { same } from '../teach/overScanned';
import type { BoxReading } from '../scanJob/reading/statblockReader';
import { holdsReading } from '../scanJob/book/tokenDraft';
import { DrawnBoxes } from './drawnBoxes';
import { nextTurn, obsidianNoteVault } from '../scanJob/noteWriter';
import type { BookReading } from '../scanJob/reading/bookReading';
import type { RoutedReader } from '../scanJob/reading/readingRoute';
import { initialExtractionState, type ExtractionState, type ScanPhase } from './extractionState';
import { ownReadingOf } from './ownReading';
import { openingMode, type SystemChoice, type SystemMemory } from './bookSystem';
import { ExtractionSystem } from './ExtractionSystem';
import { renderHelpers } from '../book/workerScanPages';
import { Autosave, type AutosaveTarget } from '../store/autosave';
import { BookFrames } from '../teach/BookFrames';
import { BookHistory } from '../teach/BookHistory';
import { BookTeacher, type BookTeacherDeps } from '../teach/BookTeacher';
import type { LayerLine } from '../scan/scanTypes';
import type { BookRecognition } from '../scanJob/recognition/bookRecognition';
import type { PicturedPages } from '../scanJob/recognition/picturedPages';
import { ExtractionRecognition } from './extractionRecognition';
import { NO_TEACHING } from '../teach/bookTeaching';
import { stoppedTask } from '../worker/protocol';
import { showNotice } from '../ui/notice/notices';
import type { NoteOrigins } from '../store/noteOrigins';

/**
 * Extract mode of a Book: its Draft (`book`), which holds the statblocks the user draws a box around and no other, what is read in those boxes,
 * which teach a Book with text or recognised pages (`teacher`), and the Import. A Book with text opens at once; a scanned one is read through first
 * (`goOn`), so a box takes the reading made of it then. Nothing the reader finds by itself is shown. A Book has one only once Extract mode needs it, or when it was read or drafted before. Its state is
 * its own: others read the store and change it through its commands. A note an Import wrote that changes in the vault is read back into the Draft.
 */

export interface ExtractionDeps {
  readonly app: App;
  readonly document: PdfDocument;
  /** Cuts the figures out of squares that ask for it; `null` where nothing can. */
  readonly cutOuts?: CutOuts | null;
  readonly pdf: DraftPdf;
  readonly reader: RoutedReader;
  readonly reading: BookReading;
  /** The PDF allows its text to be copied, so its statblocks may be read. */
  readonly extractable: boolean;
  /** The Draft as its file holds it: the extraction opens on it, without reading the pages again. */
  readonly draft: BookDraft | null;
  readonly drafts: AutosaveTarget<BookDraft>;
  /** What the user taught of the Book's layout, kept per Book. */
  readonly teachings: BookTeacherDeps['files'];
  /** Where the notes of Imports came from. */
  readonly origins: Pick<NoteOrigins, 'forget'>;
  /** Atlas as it is now, its game systems, and the statblock templates. */
  readonly atlas: AtlasSource;
  /** What a statblock or a folder without a name is called. */
  readonly unnamed: string;
  /** What a token without a name is called. */
  readonly unnamedToken: string;
  /** The game system chosen for the Book, kept by its entry. */
  readonly system: SystemMemory;
  /** The collection the Book is in, as its entry keeps it; `null` for none known. */
  readonly bookCollection: () => string | null;
  /** How many more PDF workers draw pages while the book is read; by the machine's threads where not given. */
  readonly renderHelpers?: number;
  /** Our recogniser's reading of a scanned Book's pages, which teaching reads; `null` for a Book with text. */
  readonly recognition?: BookRecognition | null;
  /** The pages of a Book with text that are pictures themselves; `null` for a scanned one. */
  readonly pictured?: PicturedPages | null;
}

/** The extraction's store as others get it: to read and follow, never to set. */
export type ReadonlyStore<T> = Pick<StoreApi<T>, 'getState' | 'getInitialState' | 'subscribe'>;

export class Extraction {
  readonly store: ReadonlyStore<ExtractionState>;
  /** The Draft: its edits, the Import (`save`), Undo. */
  readonly book: ScanBook;
  /** Teaching the Book by boxing its statblocks; `null` for a Book of scanned pages that is not recognised, whose boxes are read one by one. */
  readonly teacher: BookTeacher | null;
  /** The frames the user gives its statblocks. */
  readonly frames: BookFrames;
  /** The way back through what the user did to it. */
  readonly history: BookHistory;
  /** A scanned Book's pages recognised for teaching. */
  readonly recognition: ExtractionRecognition | null;
  private readonly state: StoreApi<ExtractionState>;
  private running: AbortController | null = null;
  private readonly drawnBoxes: DrawnBoxes;
  private readonly stopWatching: () => void;
  private disposed = false;
  private readonly system: ExtractionSystem;

  constructor(private readonly deps: ExtractionDeps) {
    const { app, document, pdf } = deps;
    const draft = deps.draft && onlyDrawn(deps.draft);
    this.drawnBoxes = new DrawnBoxes(deps.reader, document);
    const initial = { ...deps.reading.firstState(initialExtractionState(pdf.fileName, deps.unnamed), pdf.pageCount), schema: deps.reading.schema };
    const opened = holdsReading(draft);
    this.state = createStore<ExtractionState>()(() => (draft && opened
      ? { ...initial, step: 'book', phase: { kind: 'read' }, templateId: draft.templateId, folder: draft.folder, draft }
      : { ...initial, draft, folder: draft?.folder ?? initial.folder }));
    this.store = this.state;
    this.history = new BookHistory({ store: this.state, book: () => this.book, teacher: () => this.teacher, teaches: () => this.teaches });
    this.book = new ScanBook({
      store: this.state,
      vault: () => obsidianNoteVault(app),
      picture: (crop, side) => document.picture(crop.page, crop.rect, side),
      cutOut: (crop, ring, side) => deps.cutOuts?.fineToken(crop, ring, side) ?? Promise.resolve(null),
      withPictureHelpers: (pages, use) => (document.withPictureHelpers ? document.withPictureHelpers(pages, use) : use()),
      vaultPicture: (path) => vaultPicture(obsidianNoteVault(app), path),
      edited: (before, after, action) => this.history.drafted(before, after, action),
      notesGone: (paths) => deps.origins.forget(paths),
      readBox: (box) => this.readScanned(box) ?? this.drawnBoxes.read(box),
      laid: () => this.system.refit(),
      atlas: () => deps.atlas.getSnapshot(),
      autosave: new Autosave<BookDraft>(deps.drafts, 'draft'),
      pdf,
      names: { unnamed: deps.unnamed, token: deps.unnamedToken },
      pause: nextTurn,
    });
    this.system = new ExtractionSystem({
      ...deps, store: this.state, book: this.book, readsAgain: () => this.readsAgain, disposed: () => this.disposed,
      readAgain: (settle) => void this.teacher?.readAgain(settle),
    });
    if (!opened) this.state.setState({ templateId: this.system.templateOf(deps.reading.template) });
    const { reader: { teach }, recognition = null } = deps;
    this.recognition = recognition && new ExtractionRecognition({
      recognition,
      store: this.state,
      read: () => holdsReading(this.state.getState().draft) || this.state.getState().phase.kind === 'read',
      scanned: () => (this.readByText ? null : this.deps.reading.statblocks ?? null),
      layOut: (signal) => (teach ? document.readPages(signal, 0, (pages) => teach(pages, NO_TEACHING, signal, this.system.into(), this.own)) : Promise.resolve()),
    });
    deps.pictured?.onRecognised((pictured) => this.state.setState({ pictured }));
    this.teacher = teach && new BookTeacher({
      store: this.state,
      edit: (action) => {
        this.book.edit(action);
        this.system.refit();
      },
      history: this.history,
      sha256: pdf.sha256,
      files: deps.teachings,
      notify: (message) => showNotice(message),
      takes: (template) => this.system.templateOf(template) === template,
      teach: async (step, signal) => {
        const reply = await document.readPages(signal, 0, (pages) => teach(pages, step, signal, this.system.into(), this.own));
        return this.recognition ? this.recognition.laid(reply, step) : reply;
      },
    });
    this.frames = new BookFrames({ store: this.state, book: this.book, teacher: this.teacher, teaches: () => this.teaches, history: this.history });
    this.stopWatching = watchNotes(app, (path) => this.book.recordsNote(path), () => void this.book.readVault());
    if (draft) {
      this.book.edit({ type: 'seen', pdf });
      void this.book.readVault();
    }
    if (opened) void this.system.refreshTemplates();
    else if (this.state.getState().phase.kind === 'read') void this.openBook();
  }

  /**
   * Opens the Book for its statblocks to be drawn; a scanned one once it is read, or on from where a stopped or failed Reading left it. One that runs
   * or is done, and a book only to read, are left alone.
   */
  goOn(): void {
    if (!this.mayRead) return;
    if (this.readsFirst) {
      void this.read();
      return;
    }
    this.state.setState({ phase: { kind: 'read' } });
    void this.openBook();
  }

  /** The Book is read through before it opens: a scanned one, whose reader knows its words by all of its pages. */
  get readsFirst(): boolean {
    return this.deps.reader.partial !== null;
  }

  /** The Book is read for another game system, as `ExtractionSystem.chooseSystem` says. */
  chooseSystem(choice: SystemChoice): void {
    this.system.chooseSystem(choice);
  }

  /** Stops the Reading; the statblocks read so far stay. */
  stop(): void {
    const { phase } = this.state.getState();
    this.running?.abort();
    if (phase.kind === 'reading') this.state.setState({ phase: this.stopped() });
  }

  /** Reads the book again from its first page, past its kept Reading, which the new one replaces as it goes; not one with a Draft, whose statblocks are the Draft's. */
  readAgain(): void {
    const { draft, phase } = this.state.getState();
    if (holdsReading(draft) || phase.kind === 'reading') return;
    this.deps.reading.restart();
    this.state.setState({ step: 'reading', phase: { kind: 'idle' } });
    this.goOn();
  }

  /** The page, counted from 1, a stopped Reading goes on from; `null` where it begins again. */
  get resumesAt(): number | null {
    return this.deps.reading.resumesAt;
  }

  /** What the Reading of a scanned Book made of the statblock in `box`; `null` where it read none there. */
  private readScanned(box: Crop): Promise<BoxReading> | null {
    const read = this.deps.reading.statblocks?.find((statblock) => same(statblock, box));
    return read ? Promise.resolve({ fields: read.fields, doubts: read.doubts, ...(read.regions ? { regions: read.regions } : {}) }) : null;
  }

  /**
   * A box drawn on the Book teaches it rather than being read by itself: a Book with text always, a scanned one once
   * every page is recognised.
   */
  get teaches(): boolean {
    return this.teacher !== null && (this.recognition ? this.recognition.done : this.readByText);
  }

  /** Teaching goes over the scan reader's reading of a scanned Book (`overScanned`), which keeps its statblocks. */
  get teachesOverScan(): boolean {
    return this.teaches && !this.readByText;
  }

  /** A Book its text reader read is read again for another game system, its boxes and changed values kept. */
  get readsAgain(): boolean {
    return this.teacher !== null && this.readByText;
  }

  /** A page's lines as our recogniser read them, where the Book is taught from those; `null` for a page read by its text. */
  readonly recognisedLines = (page: number): readonly LayerLine[] | null => this.recognition?.lines(page) ?? this.deps.pictured?.lines(page) ?? null;

  /** What teaches the letters of a Book whose fonts say none; `null` for any other. */
  get letters(): OcrTextJson | null {
    return this.deps.pictured?.teaching ?? null;
  }

  /** How the Book is read where no profile knows it; `null` for a scanned Book whose teaching goes over the scan reader's reading, and where the vault's templates read it. */
  private get own(): ReturnType<typeof ownReadingOf> | null {
    return this.teachesOverScan ? null : ownReadingOf(this.deps, this.state.getState());
  }

  /** Something reads or writes with the PDF: the Reading, a drawn box, an Import. */
  get busy(): boolean {
    return this.running !== null || this.drawnBoxes.busy || (this.teacher?.busy ?? false) || this.book.busy;
  }

  /** The book is forgotten: its Reading keeps nothing more, and the Draft's file goes once a save under way has stopped. */
  async forget(): Promise<void> {
    this.deps.reading.close();
    this.recognition?.close(true);
    await Promise.all([this.book.forget(), this.teacher?.forget()]);
  }

  /** Resolves once the Draft and the teaching have written what they hold. */
  dispose(): Promise<void> {
    if (this.disposed) return Promise.resolve();
    this.disposed = true;
    this.stopWatching();
    const written = this.book.close();
    this.running?.abort();
    this.drawnBoxes.dispose();
    const taught = this.teacher?.dispose();
    this.recognition?.close(false);
    return Promise.all([written, taught]).then(() => undefined);
  }

  /** No Reading runs or is done, and the Book's statblocks may be read. */
  private get mayRead(): boolean {
    const phase = this.state.getState().phase.kind;
    return !this.disposed && !this.running && this.deps.extractable && phase !== 'reading' && phase !== 'read';
  }

  /**
   * The Book's statblocks were read by its text reader: those of a Book with text always, those of a scanned one as its
   * kept Reading's stamp says; without one that stands, as its Draft names a template other than the scan reader's.
   */
  private get readByText(): boolean {
    const { reader: { partial }, reading: { readBy } } = this.deps;
    return !partial || (readBy === null ? this.state.getState().draft?.templateId !== partial.template : readBy === 'text');
  }

  /** A stopped Reading at the page it goes on from, as its card and the library name it: pages are read several at once, so one under way may lie ahead. */
  private stopped(): ScanPhase {
    return { kind: 'stopped', page: this.resumesAt ?? 1, total: this.deps.pdf.pageCount };
  }

  private async read(): Promise<void> {
    const controller = new AbortController();
    this.running = controller;
    const total = this.deps.pdf.pageCount;
    const resumed = this.deps.reading.resumed;
    this.state.setState({ step: 'reading', phase: { kind: 'reading', page: resumed?.page ?? 1, total }, skippedPages: resumed?.skippedPages ?? [] });
    try {
      const into = this.system.into({ ...this.system.sources(), templates: await this.deps.atlas.templates() });
      const { outcome, skipped } = await this.deps.document.readPages(controller.signal, this.deps.renderHelpers ?? renderHelpers(), async (pages) => ({
        outcome: await this.deps.reading.read(pages, controller.signal, {
          onPage: (page) => {
            if (!controller.signal.aborted) this.state.setState({ phase: { kind: 'reading', page: page + 1, total } });
          },
          onFound: () => undefined,
        }, into, this.own),
        skipped: pages.skipped,
      }));
      this.state.setState({ schema: outcome.schema ?? null, skippedPages: [...skipped].sort((a, b) => a - b), templateId: this.system.templateOf(outcome.template) });
      if (!outcome.complete || controller.signal.aborted) return;
      this.state.setState({ phase: { kind: 'read' } });
      await this.openBook();
      this.recognition?.go();
    } catch (error: unknown) {
      // A reader that was stopped may end by throwing: that is the stop, not a failure.
      if (!controller.signal.aborted && !stoppedTask(error) && !this.disposed) this.state.setState({ phase: { kind: 'failed', message: messageOf(error) } });
    } finally {
      // A page under way when it stopped may have been finished since.
      if (controller.signal.aborted && !this.disposed && this.state.getState().phase.kind === 'stopped') this.state.setState({ phase: this.stopped() });
      if (this.running === controller) this.running = null;
    }
  }

  /** Opens the Draft with the template chosen for the Book and no statblock, for the user to draw a box around each. */
  private async openBook(): Promise<void> {
    const templates = await this.deps.atlas.templates();
    // A Reading begun again meanwhile opens the Draft once it ends.
    if (this.disposed || holdsReading(this.state.getState().draft) || this.state.getState().phase.kind === 'reading') return;
    this.system.fit(templates);
    this.book.open(openingMode(this.state.getState().templateId));
  }
}
