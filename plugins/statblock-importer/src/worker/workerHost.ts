import type { MupdfRuntime } from '../source/mupdfLoader';
import { figureName } from '../cutOut/names/figureName';
import { figurePrint } from '../cutOut/names/figurePrint';
import { pixelsOf } from '../cutOut/work/figurePixels';
import { MAX_FILE_BYTES, openMupdf } from '../source/mupdfSource';
import { openByteSource, PdfSourceGoneError } from '../source/pdfByteSource';
import type { PageText, PdfSource } from '../source/PdfSource';
import type { PageContent, RenderedImage } from '../source/pdfTypes';
import type { RawIndexPage } from '../read/headingDetect';
import type { LayerLine } from '../scan/scanTypes';
import { contentLines } from '../textReader/letters/contentLines';
import { glyphCounts, learningPages } from '../textReader/letters/learningPages';
import { unpackOcrText, type OcrTextJson } from '../textReader/ocr/ocrText';
import { withOcrText } from '../textReader/ocr/textSource';
import type { OwnReading } from '../ownSchema/bookSchemaRecord';
import { readOwnBook, teachOwnBook } from '../ownSchema/ownBook';
import { knownProfile, readLayout } from '../textReader/readLayout';
import { layOutTextBook, type TextBookRequest, type TextPages } from '../textReader/readTextBook';
import { teachBook } from '../textReader/teach/teachBook';
import { TeachingBook } from '../textReader/teach/teachingBook';
import { offersGrammar } from '../textReader/threeActions/grammarFor';
import { ScanTasks } from './scanTasks';
import { BUILD_EXTRACTS } from '../plugin/extracts';
import { BOOK_HANG_MS, HANG_MS, type ErrorKind, type IndexedPageEntry, type OpenResult, type PageBitmap, type PagesWithoutText, type PictureSpec, type WorkerMethod, type WorkerProgress, type WorkerRequest, type WorkerResults } from './protocol';

/**
 * What the worker does with each request, apart from the message plumbing (`pdfWorker.ts`), so
 * tests can drive it in Node. One document is open at a time, with the lines its last reading by
 * text laid out, which teaching reads again and again. The file's "no extraction" permission is
 * respected: such a file's pages are drawn and its links followed, and none of its text is read.
 */

export interface HostDeps {
  readonly loadRuntime: () => Promise<MupdfRuntime>;
  readonly sha256: (bytes: Uint8Array) => Promise<string>;
  /** Turns pixels into an `ImageBitmap` where the platform has one. */
  readonly toBitmap?: (image: RenderedImage) => Promise<ImageBitmap>;
  /** Encodes a rendered crop into PNG bytes off the main thread. */
  readonly encodePicture?: (image: RenderedImage, spec: PictureSpec) => Promise<ArrayBuffer>;
  /** Current size of MuPDF's linear wasm memory in bytes, for worker pool reuse decisions. */
  readonly wasmBytes?: () => number;
}

export class HostError extends Error {
  constructor(readonly kind: ErrorKind, message: string) {
    super(message);
    this.name = 'HostError';
  }
}

/** Hears of each step a request comes to, which may take up to `hangMs`; the request goes on once it resolves. */
export type HostProgress = (progress: WorkerProgress, hangMs: number) => Promise<void>;

/** Hears how many of a PDF's bytes an open has hashed, of `total`. */
export type HostRead = (read: number, total: number) => void;

const NO_PROGRESS: HostProgress = () => Promise.resolve();

export interface HostReply {
  readonly result: WorkerResults[WorkerMethod];
  readonly transfer: Transferable[];
}

/** How the Book is read by its own print; `null` where a profile or a grammar knows it, or its reading is laid over the scan reader's. */
const ownReading = (book: TeachingBook, { profiles, templates, own = null }: TextBookRequest): OwnReading | null => (own && !(book.hasGrammar && offersGrammar(templates)) && knownProfile(profiles, book.facts) === null ? own : null);

const KEPT_PAGES = 12;
/** A build that extracts no statblocks asks its worker for no reading of them, and its worker holds no reader. */
const NO_STATBLOCKS = 'This build reads no statblocks.';

export class WorkerHost {
  private source: PdfSource | null = null;
  private mayExtract = false;
  private readonly pages = new Map<number, PageContent>();
  private laidOut: TeachingBook | null = null;
  /** The recognised pages the book was laid out with. */
  private laidOutWith: OcrTextJson | null = null;
  /** The book's pages with the letters last asked for, learned once. */
  private lettered: { readonly from: OcrTextJson; readonly pages: TextPages } | null = null;
  private readonly scan = new ScanTasks(() => this.readable());

  constructor(private readonly deps: HostDeps) {}

  async handle(request: WorkerRequest, progress: HostProgress = NO_PROGRESS, read: HostRead = () => undefined): Promise<HostReply> {
    try {
      return await this.dispatch(request, progress, read);
    } catch (error: unknown) {
      if (error instanceof PdfSourceGoneError) throw new HostError('file-gone', error.message);
      throw error;
    }
  }

  private async dispatch(request: WorkerRequest, progress: HostProgress, read: HostRead): Promise<HostReply> {
    switch (request.method) {
      case 'open': return { result: await this.open(request, read), transfer: [] };
      case 'close':
        this.close();
        return { result: { wasmBytes: this.deps.wasmBytes?.() ?? 0 }, transfer: [] };
      case 'render': {
        const source = this.opened();
        const image = request.rect ? source.renderRegion(request.page, request.rect, request.scale, request.draws) : source.renderPage(request.page, request.scale);
        const bitmap = await this.bitmap(image);
        return { result: bitmap, transfer: bitmap.bitmap ? [bitmap.bitmap] : bitmap.rgba ? [bitmap.rgba.buffer] : [] };
      }
      case 'render-regions': {
        const source = this.opened();
        const images = source.renderRegions ? source.renderRegions(request.page, request.regions) : request.regions.map(({ rect, scale }) => source.renderRegion(request.page, rect, scale));
        const bitmaps = await Promise.all(images.map((image) => this.bitmap(image)));
        const transfer: Transferable[] = [];
        for (const bitmap of bitmaps) {
          if (bitmap.bitmap) transfer.push(bitmap.bitmap);
          else if (bitmap.rgba) transfer.push(bitmap.rgba.buffer);
        }
        return { result: bitmaps, transfer };
      }
      case 'render-pictures': {
        const encode = this.deps.encodePicture;
        if (!encode) throw new Error('Worker picture encoding is unavailable.');
        const source = this.opened();
        const specs = request.pictures.map(({ rect, scale }) => ({ rect, scale }));
        const images = source.renderRegions ? source.renderRegions(request.page, specs) : specs.map(({ rect, scale }) => source.renderRegion(request.page, rect, scale));
        const encoded = await Promise.all(images.map((image, index) => encode(image, request.pictures[index]!)));
        return { result: encoded, transfer: encoded };
      }
      case 'figure-name': {
        if (!this.mayExtract) return { result: { name: null }, transfer: [] };
        const source = this.readable();
        const page = figurePrint(source.page(request.page));
        const other = request.facing === null || !page.lines.length ? null : figurePrint(source.page(request.facing));
        return { result: { name: figureName(page, request.rect, other) }, transfer: [] };
      }
      case 'page-art': {
        const source = this.opened();
        if (!source.pageArt) throw new Error('This source cuts nothing out.');
        const art = source.pageArt(request.page, request.area, request.framed, request.scale, request.onlyArt);
        return { result: art, transfer: pixelsOf(art) };
      }
      case 'read-text': {
        if (!BUILD_EXTRACTS) throw new Error(NO_STATBLOCKS);
        const book = await this.layOut(request, progress);
        const { lines, detection, skipped } = book.laidOut;
        const own = ownReading(book, request);
        if (own) return { result: { read: readOwnBook(book, own), skipped }, transfer: [] };
        return { result: { read: readLayout(lines, request.profiles, request.templates, { detection, facts: book.facts, reading: book.reading(request.templates) }), skipped }, transfer: [] };
      }
      case 'teach-text': {
        if (!BUILD_EXTRACTS) throw new Error(NO_STATBLOCKS);
        const book = this.laidOut && this.laidOutWith === (request.ocr ?? null) ? this.laidOut : await this.layOut(request, progress);
        await progress({ pass: 'book' }, BOOK_HANG_MS);
        const own = ownReading(book, request);
        if (own) return { result: { ...teachOwnBook(book, request.teaching, own), skipped: book.laidOut.skipped }, transfer: [] };
        return { result: { ...teachBook(book, request.teaching, request.profiles, request.templates), skipped: book.laidOut.skipped }, transfer: [] };
      }
      case 'pages-without-text': return { result: this.withoutText(request.pages), transfer: [] };
      case 'scan-layer': return { result: this.layer(request.page, request.letters ?? null), transfer: [] };
      case 'reader-page': {
        const page = this.opened().readerPage(request.page, this.mayExtract);
        return { result: this.mayExtract ? page : { ...page, lines: [] }, transfer: [] };
      }
      case 'page-labels': return { result: this.opened().pageLabels?.() ?? null, transfer: [] };
      case 'image-draws': return { result: this.opened().imageDraws?.(request.page) ?? [], transfer: [] };
      case 'scan-gray': {
        const raster = this.scan.gray(request.page, request.width);
        return { result: raster, transfer: [raster.data.buffer] };
      }
      case 'index-pages': return { result: { pages: this.indexPages(request.pages, request.budgetMs) }, transfer: [] };
      case 'layers': return { result: this.opened().layers?.() ?? [], transfer: [] };
      case 'set-layer': return { result: this.opened().setLayerVisible?.(request.index, request.visible) ?? [], transfer: [] };
      case 'apply-layers': return { result: this.opened().applyLayerOverrides?.(request.layers) ?? [], transfer: [] };
    }
  }

  private async open({ file, password, known = null, sampleText: sample, layers }: Extract<WorkerRequest, { method: 'open' }>, read: HostRead): Promise<OpenResult> {
    const sampleText = sample !== false;
    this.close();
    if (file instanceof Blob && file.size > MAX_FILE_BYTES) return { kind: 'too-large', limit: MAX_FILE_BYTES };
    if (file instanceof ArrayBuffer && file.byteLength > MAX_FILE_BYTES) return { kind: 'too-large', limit: MAX_FILE_BYTES };
    const byteSource = await openByteSource(file);
    if (byteSource.byteLength > MAX_FILE_BYTES) {
      byteSource.close();
      return { kind: 'too-large', limit: MAX_FILE_BYTES };
    }
    const usableKnown = known && known.byteLength === byteSource.byteLength && (!sampleText || known.pageCount === 0 || known.textCoverage.sampled.length > 0) ? known : null;
    try {
      const runtimeLoading = this.deps.loadRuntime();
      void runtimeLoading.catch(() => undefined);
      byteSource.prepare();
      try {
        const sha256 = usableKnown ? usableKnown.sha256 : await byteSource.sha256(this.deps.sha256, (bytes) => read(bytes, byteSource.byteLength));
        const runtime = await runtimeLoading;
        const outcome = openMupdf(runtime.mupdf, { bytes: byteSource, sha256, known: usableKnown, sampleText, ...(password === undefined ? {} : { password }) });
        if (outcome.kind !== 'opened') {
          byteSource.close();
          return outcome;
        }
        this.source = outcome.source;
        if (layers && Object.keys(layers).length > 0) outcome.source.applyLayerOverrides?.(layers);
        const info = outcome.source.info();
        this.mayExtract = info.mayExtract;
        return { kind: 'opened', info };
      } finally {
        byteSource.idle();
      }
    } catch (error: unknown) {
      if (!this.source) byteSource.close();
      else this.close();
      throw error;
    }
  }

  private close(): void {
    this.source?.close();
    this.source = null;
    this.mayExtract = false;
    this.pages.clear();
    this.laidOut = null;
    this.laidOutWith = null;
    this.lettered = null;
  }

  /** The open book laid out by its text, kept for teaching in place of the one laid out before. */
  private async layOut(request: TextBookRequest, progress: HostProgress): Promise<TeachingBook> {
    if (!BUILD_EXTRACTS) throw new Error(NO_STATBLOCKS);
    const book = new TeachingBook(await layOutTextBook(this.textPages(), request, (step) => progress(step, step.pass === 'book' ? BOOK_HANG_MS : HANG_MS)));
    this.laidOut = book;
    this.laidOutWith = request.ocr ?? null;
    return book;
  }

  private opened(): PdfSource {
    if (!this.source) throw new HostError('no-document', 'No PDF is open.');
    return this.source;
  }

  private readable(): PdfSource {
    const source = this.opened();
    if (!this.mayExtract) throw new HostError('no-extraction', 'The PDF does not allow copying its text.');
    return source;
  }

  /** The open book's pages for its reading by text: a page that fails is passed over, a book closed or not to be copied ends it. */
  private textPages(): TextPages {
    return {
      count: this.readable().info().pageCount,
      read: (page, use) => {
        try {
          return use(this.content(page));
        } catch (error: unknown) {
          if (error instanceof HostError && error.kind !== 'page-failed') throw error;
          return null;
        }
      },
    };
  }

  /** Those of `pages` that show no text; one that cannot be read has none to tell of. */
  private withoutText(pages: readonly number[]): PagesWithoutText {
    const source = this.readable();
    const textOf = (page: number): PageText => {
      try {
        return source.pageText(page);
      } catch (error: unknown) {
        if (error instanceof PdfSourceGoneError) throw error;
        return 'text';
      }
    };
    const texts = pages.map(textOf);
    const unlettered = pages.filter((_, at) => texts[at] === 'unlettered');
    return { pictured: pages.filter((_, at) => texts[at] === 'none'), learning: unlettered.length > 0 ? learningPages(glyphCounts(this.textPages()), unlettered) : [] };
  }

  /** A page's lines of words, with the letters `letters` teaches where its fonts say none. */
  private layer(page: number, letters: OcrTextJson | null): LayerLine[] {
    if (letters && this.readable().pageText(page) === 'unlettered') {
      if (this.lettered?.from !== letters) this.lettered = { from: letters, pages: withOcrText(this.textPages(), unpackOcrText(letters)) };
      return this.lettered.pages.read(page, contentLines) ?? [];
    }
    return this.scan.layer(page);
  }

  private content(page: number): PageContent {
    const kept = this.pages.get(page);
    if (kept) return kept;
    let content: PageContent;
    try {
      content = this.readable().page(page);
    } catch (error: unknown) {
      if (error instanceof HostError || error instanceof PdfSourceGoneError) throw error;
      throw new HostError('page-failed', `Page ${page + 1} could not be read: ${error instanceof Error ? error.message : String(error)}`);
    }
    this.pages.set(page, content);
    if (this.pages.size > KEPT_PAGES) {
      const oldest = this.pages.keys().next().value;
      if (oldest !== undefined) this.pages.delete(oldest);
    }
    return content;
  }

  private indexPages(pages: readonly number[], budgetMs = 16): readonly IndexedPageEntry[] {
    const source = this.readable();
    if (source.indexPages) return source.indexPages(pages, budgetMs);
    const started = performance.now();
    const read: IndexedPageEntry[] = [];
    for (const page of pages) {
      read.push({ page, data: this.readIndexPage(source, page) });
      if (budgetMs > 0 && performance.now() - started >= budgetMs) break;
    }
    return read;
  }

  private readIndexPage(source: PdfSource, page: number): RawIndexPage {
    try {
      if (source.indexPage) return source.indexPage(page);
      const layer = source.layerLines(page);
      const height = source.info().pages[page]?.height ?? 0;
      const lines = layer.flatMap((line) => {
        const text = line.text.replace(/\s+/g, ' ').trim();
        if (!text) return [];
        const size = Math.round(Math.max(0, line.y1 - line.y0) * 10) / 10;
        return [{ text, size, bold: false, rect: [Math.round(line.x0), Math.round(line.y0), Math.round(line.x1), Math.round(line.y1)] as const, block: 0 }];
      });
      return { height, lines };
    } catch (error: unknown) {
      if (error instanceof HostError || error instanceof PdfSourceGoneError) throw error;
      return { height: 0, lines: [] };
    }
  }

  private async bitmap(image: RenderedImage): Promise<PageBitmap> {
    if (!this.deps.toBitmap) return { width: image.width, height: image.height, bitmap: null, rgba: image.rgba };
    return { width: image.width, height: image.height, bitmap: await this.deps.toBitmap(image), rgba: null };
  }
}
