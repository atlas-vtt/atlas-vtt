import type { Shelf } from '../shelf/Shelf';
import type { AtlasSource } from '../atlas/atlas';
import { bookStatus, sameStatus, UNREAD, type BookStatus } from './bookStatus';
import type { CutOuts } from '../cutOut/work/CutOuts';
import type { PdfDocument } from './pdfDocument';
import type { SystemMemory } from '../extract/bookSystem';
import type { Extraction } from '../extract/Extraction';
import type { TokenWork } from '../tokens/TokenWork';
import type { FrameFinder } from '../cutOut/work/frameAt';
import { figureNames, type FigureNames } from '../cutOut/names/figureNames';
import { Figures } from '../tokens/Figures';
import { TokenPictures } from '../tokens/TokenPictures';
import { drawTokenPicture } from '../tokens/drawTokenPicture';
import type { BookWork } from './bookWork';
import { BookReader } from '../read/BookReader';
import type { ReaderRecord } from '../read/readerTypes';
import type { AutosaveTarget } from '../store/autosave';
import { draftPdfOf, type DraftPdf } from './pdfRecord';
import { PageTexts } from '../read/pageTexts';
import { BookSearchIndex, type SearchIndexStore } from '../read/bookSearchIndex';
import type { BookSource } from './bookSource';

/**
 * A Book open in this session, what its Panel holds: its PDF document, its reader record (Read mode: page, bookmarks,
 * highlights), its pages' text for search, and its work once its second tab needs it: its extraction, or in a build
 * that extracts no statblocks its token making. Outsiders follow its status. The session outlives its Panel, so a
 * Reading goes on while the Panel is stashed or closed.
 */

interface SessionParts {
  readonly sessionId: string;
  readonly fileName: string;
  readonly source: BookSource;
  readonly document: PdfDocument;
  /** Cuts the figures out of squares that ask for it; `null` where nothing can. */
  readonly cutOuts?: CutOuts | null;
  /** The PDF allows its text to be copied, so its statblocks may be read; a book that does not is only read. */
  readonly extractable: boolean;
  /** The game system chosen for the book, and the one offered before it is read. */
  readonly system: SystemMemory;
  /** Where the book's pages are scanned: the one template the scan reader reads them into; `null` for a book with text. Asked only by Extract mode, which makes the readers. */
  readonly scannedFor: () => string | null;
  /** Atlas as it is now, and the statblock templates. */
  readonly atlas: AtlasSource;
  /** The book's reader record as its file holds it, and where it is written. */
  readonly readerRecord: ReaderRecord;
  readonly readerFiles: AutosaveTarget<ReaderRecord>;
  /** Optional persisted search index files (`BookStore.searchIndexes`). */
  readonly searchIndexFiles?: SearchIndexStore | null;
  /** The book was read or drafted before: its work is made at once. */
  readonly extracted: boolean;
  /** Flushes any deferred catalogue write once the session's files finish writing on close. */
  readonly onClosed?: () => Promise<void>;
  /** The library's books as a search reaches them all, once the importer has it; none where books are opened alone. */
  readonly shelf?: () => Shelf | null;
}

/** A session that extracts statblocks. */
interface ExtractingParts extends SessionParts {
  /** Makes the book's extraction; asked once, when Extract mode first needs it. */
  readonly extraction: () => Extraction;
  readonly tokens?: never;
}

/** A session of a build that extracts no statblocks. */
interface TokenParts extends SessionParts {
  /** Makes the book's token making; asked once, when its tab first needs it. */
  readonly tokens: () => TokenWork;
  readonly extraction?: never;
}

export type BookSessionDeps = ExtractingParts | TokenParts;

function makesTokens(deps: BookSessionDeps): deps is TokenParts {
  return deps.tokens !== undefined;
}

/** The work a session made, with what it is. */
type Attached = { readonly extracts: true; readonly work: Extraction } | { readonly extracts: false; readonly work: TokenWork };

export class BookSession {
  /** Cuts the figures out of squares that ask for it; `null` where nothing can. */
  readonly cutOuts: CutOuts | null;
  /** The same figures as the book's screens show them; `null` where nothing can be cut out. */
  readonly figures: Figures | null;
  /** Finds the square a click on a page stands for; `null` where nothing can be cut out. */
  readonly frames: FrameFinder | null;
  /** Reads the names the book prints for its figures, over the spreads as they are paired now. */
  readonly figureNames: FigureNames;
  readonly sessionId: string;
  readonly fileName: string;
  readonly source: BookSource;
  readonly document: PdfDocument;
  /** The PDF's SHA-256: the book's identity, which its files are named by. */
  readonly sha256: string;
  readonly pdf: DraftPdf;
  readonly system: SystemMemory;
  readonly scannedFor: () => string | null;
  /** The book as it is read: its record of tab, page, bookmarks and highlights, and its pages' text and links. */
  readonly reader: BookReader;
  readonly atlas: AtlasSource;
  /** The pages' text layers for search, read once this session. */
  readonly texts: PageTexts;
  /** The token list's pictures, one held per token while the book is open. */
  readonly tokenPictures: TokenPictures;
  /** No longer follows which layers of the PDF show. */
  private readonly layers: (() => void) | null;
  /** Background whole-book search index, built in the PDF worker and cached on disk. */
  readonly searchIndex: BookSearchIndex;
  /** The library's books as this book's search reaches them all; `null` where there is no library to search. */
  get shelf(): Shelf | null {
    return this.deps.shelf?.() ?? null;
  }

  readonly createdAt = Date.now();
  private attached: Attached | null = null;
  private offWork: () => void = () => undefined;
  private status: BookStatus = UNREAD;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly deps: BookSessionDeps) {
    const { document } = deps;
    this.sessionId = deps.sessionId;
    this.fileName = deps.fileName;
    this.source = deps.source;
    this.document = document;
    this.cutOuts = deps.cutOuts ?? null;
    this.sha256 = document.info.sha256;
    this.pdf = draftPdfOf(document.info, deps.fileName, deps.source);
    this.atlas = deps.atlas;
    this.system = deps.system;
    this.scannedFor = deps.scannedFor;
    this.texts = new PageTexts((page) => document.pageText(page));
    const { cutOuts } = this;
    this.figures = cutOuts && new Figures((crop) => cutOuts.figure(crop), () => document.renderRevision?.() ?? 0);
    this.frames = cutOuts;
    this.figureNames = { nameFor: (page, rect) => figureNames(document, this.reader.store.getState().firstPagePaired === true).nameFor(page, rect) };
    this.tokenPictures = new TokenPictures(drawTokenPicture(document, this.figures), () => document.renderRevision?.() ?? 0);
    this.layers = document.subscribeRenders?.(() => this.tokenPictures.drawAnew()) ?? null;
    this.searchIndex = new BookSearchIndex({
      sha256: document.info.sha256,
      pageCount: document.info.pageCount,
      mayExtract: document.info.mayExtract,
      files: deps.searchIndexFiles ?? null,
      indexPages: (pages, signal, budgetMs) => (
        document.indexPages
          ? document.indexPages(pages, signal, budgetMs)
          : Promise.all(pages.map(async (page) => {
            const lines = await document.pageText(page);
            const height = document.pageSize(page).height;
            return {
              page,
              data: {
                height,
                lines: lines.flatMap((line) => {
                  const text = line.text.replace(/\s+/g, ' ').trim();
                  if (!text) return [];
                  return [{ text, size: Math.round(Math.max(0, line.y1 - line.y0) * 10) / 10, bold: false, rect: [Math.round(line.x0), Math.round(line.y0), Math.round(line.x1), Math.round(line.y1)] as const, block: 0 }];
                }),
              },
            };
          })).then((entries) => ({ pages: entries }))
      ),
    });
    this.reader = new BookReader(deps.readerRecord, { files: deps.readerFiles, page: (page) => document.readerPage(page) });
    this.reader.edit({ type: 'seen', pdf: this.pdf });
    if (deps.readerRecord.layers && Object.keys(deps.readerRecord.layers).length > 0) {
      void document.applyLayerOverrides?.(deps.readerRecord.layers).catch(() => undefined);
    }
    if (deps.extracted) this.open();
  }

  /** The book's statblocks are extracted: else its second tab makes tokens. */
  get extracts(): boolean {
    return !makesTokens(this.deps);
  }

  /** Its statblocks may be read: the PDF allows its text to be copied. */
  get extractable(): boolean {
    return this.deps.extractable;
  }

  /** The book's extraction; `null` until Extract mode needed one, and in a session that makes tokens. */
  get extraction(): Extraction | null {
    return this.attached?.extracts ? this.attached.work : null;
  }

  /** The book's token making, in a session that makes tokens; `null` until its tab needed it, and where statblocks are extracted. */
  get tokens(): TokenWork | null {
    return this.attached && !this.attached.extracts ? this.attached.work : null;
  }

  /** The book's extraction, made now where it has none; a session that makes tokens has none to make. */
  extract(): Extraction {
    const attached = this.attach();
    if (!attached.extracts) throw new Error('This build extracts no statblocks.');
    return attached.work;
  }

  /** The book's work, made now where it has none. */
  open(): BookWork {
    return this.attach().work;
  }

  private attach(): Attached {
    if (this.attached) return this.attached;
    const { deps } = this;
    const attached: Attached = makesTokens(deps) ? { extracts: false, work: deps.tokens() } : { extracts: true, work: deps.extraction() };
    const { store } = attached.work;
    this.attached = attached;
    this.status = bookStatus(store.getState());
    this.tokenPictures.follow(store.getState().draft?.tokens ?? []);
    this.offWork = store.subscribe((state) => {
      this.tokenPictures.follow(state.draft?.tokens ?? []);
      const next = bookStatus(state);
      if (sameStatus(next, this.status)) return;
      this.status = next;
      this.tell();
    });
    this.tell();
    return attached;
  }

  /** Calls `listener` whenever the status changes, or the work is made. */
  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** How far the book has come, as the library and the resume pill show it. */
  readonly getStatus = (): BookStatus => this.status;

  /** Lets the PDF's worker go while nothing reads or imports with it; the next page asked for opens it again. */
  rest(): void {
    this.searchIndex.release();
    if (!this.attached?.work.busy) this.document.rest();
  }

  /** The book is forgotten: its work and reader record take no change, and their files go. Resolves once they are gone. */
  forget(): Promise<void> {
    return Promise.all([this.attached?.work.forget(), this.reader.forget(this.sha256), this.searchIndex.forget()]).then(() => undefined);
  }

  /** Resolves once the work and the reader record have written what they hold. */
  dispose(): Promise<void> {
    this.offWork();
    this.listeners.clear();
    this.layers?.();
    this.tokenPictures.dispose();
    this.figures?.dispose();
    this.searchIndex.dispose();
    const written = Promise.all([this.attached?.work.dispose(), this.reader.close()]).then(() => this.deps.onClosed?.());
    this.document.close();
    return written;
  }

  private tell(): void {
    for (const listener of this.listeners) listener();
  }
}
