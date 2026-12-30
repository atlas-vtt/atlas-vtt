import type { OcrTextJson } from '../textReader/ocr/ocrText';
import type { PageArt } from '../cutOut/cutOut';
import type { Rect } from '../geometry/rect';
import type { ReaderPage } from '../read/readerTypes';
import type { LayerLine } from '../scan/scanTypes';
import { pictureSpec, renderPicture, renderPng } from '../scanJob/book/pictures';
import type { ReaderPages } from '../scanJob/reading/statblockReader';
import { HeldPdf } from './heldPdf';
import { afterPanelFrame, layerOverridesOf, scaledCoverPng } from './pdfCoverReuse';
import { ThumbWorkerPool } from './thumbWorkers';
import { openRenderers, renderHelpers, workerScanPages } from './workerScanPages';
import type { ImageDraw, PdfDocInfo, PdfLayer } from '../source/pdfTypes';
import { BitmapCache } from '../worker/bitmapCache';
import { openBytes } from '../worker/openBytes';
import type { PdfWorkerClient } from '../worker/PdfWorkerClient';
import type { IndexedPageBatch, OpenResult, PageBitmap, PdfFileInput } from '../worker/protocol';
import type { Lane } from '../worker/taskQueue';

/** The PDF workers a document opens its PDF in, and lets go of. */
export interface PdfWorkers {
  create(): PdfWorkerClient;
  release(client: PdfWorkerClient): void;
}

export interface PageSize {
  readonly width: number;
  readonly height: number;
}

/**
 * A Book's PDF: its pages drawn, pictured and read. Which worker holds it, opening it again once that worker was let go
 * or restarted, the order its requests run in and the renders kept are its own business. Once closed it opens nothing.
 */
export interface PdfDocument {
  readonly info: PdfDocInfo;
  /** A page's size in page points. */
  pageSize(page: number): PageSize;
  /** A page (`rect` null) or a region of it at `scale` pixels per point, kept for the next ask; it stops once every asker let go. */
  pageImage(page: number, rect: Rect | null, scale: number, signal: AbortSignal): Promise<PageBitmap>;
  /** The image `pageImage` keeps, without drawing one, so a page shown again draws at once. */
  cachedPageImage(page: number, rect: Rect | null, scale: number): PageBitmap | null;
  /** Any cached full-page render of `page` at any scale, for instant thumbnail fallback without asking the worker. */
  cachedAnyPageImage?(page: number): PageBitmap | null;
  /** A whole page at `scale` in the preload lane, not kept: a thumbnail of the side panel, which `signal` stops while it waits. */
  pageThumbnail?(page: number, scale: number, signal: AbortSignal): Promise<PageBitmap>;
  /** Keeps helper PDF workers warm while the thumbnail strip is open; returns a handle that releases them. */
  retainThumbnails?(): () => void;
  /** How many thumbnail renders this document can execute in parallel right now. */
  thumbnailConcurrency?(): number;
  /** A region of a page at `scale` pixels per point, not kept: the caller closes its bitmap. With `draws`, a picture alone (`PagePicture.draws`). */
  regionImage(page: number, rect: Rect, scale: number, draws?: readonly number[]): Promise<PageBitmap>;
  /** The name printed for the framed figure, where the book makes it clear and permits copying. */
  figureName?(page: number, rect: Rect, facing: number | null): Promise<string | null>;
  /** What the page itself says of the figure `framed` in `area` of it, at `scale` pixels per point (`PageArt`). */
  pageArt?(page: number, area: Rect, framed: Rect, scale: number, onlyArt?: boolean): Promise<PageArt>;
  /** The square `rect` of a page as a PNG at the scan's resolution (or `side` pixels for Atlas tokens), transparent beyond the page; not kept. */
  picture(page: number, rect: Rect, side?: number): Promise<ArrayBuffer>;
  /** Opens helper PDF workers while `use` renders a batch of token pictures across `pagesNeeded` distinct pages. */
  withPictureHelpers?<T>(pagesNeeded: number, use: () => Promise<T>): Promise<T>;
  /** A whole page as a PNG `width` pixels wide; not kept. */
  pagePicture(page: number, width: number): Promise<ArrayBuffer>;
  /** The page's text layer, hidden text included, as lines of words in page points. */
  pageText(page: number, letters?: OcrTextJson | null): Promise<readonly LayerLine[]>;
  /** What the book's reader draws over a page: its characters and links. */
  readerPage(page: number): Promise<ReaderPage>;
  /** The labels the PDF gives its pages, one per page; `null` where it gives none. Asked after the pages' renders. */
  pageLabels?(): Promise<readonly string[] | null>;
  /** The images a page draws, in drawing order, for the pictures the GM may show by one press; none decoded. */
  imageDraws?(page: number): Promise<readonly ImageDraw[]>;
  /** Reads a time-bounded slice of `pages` in the lowest-priority worker lane so renders and reader text go first. */
  indexPages?(pages: readonly number[], signal: AbortSignal, budgetMs?: number): Promise<IndexedPageBatch>;
  /** Optional content groups (PDF layers) of the document, and ways to toggle or re-apply overrides. */
  layers?(): Promise<readonly PdfLayer[]>;
  setLayerVisible?(index: number, visible: boolean): Promise<readonly PdfLayer[]>;
  applyLayerOverrides?(overrides: Readonly<Record<string, boolean>>): Promise<readonly PdfLayer[]>;
  renderRevision?(): number;
  subscribeRenders?(listener: () => void): () => void;
  /** The pages as a Statblock reader reads them while `use` runs, drawn by `helpers` more workers beside the document's own. */
  readPages<T>(signal: AbortSignal, helpers: number, use: (pages: ReaderPages) => Promise<T>): Promise<T>;
  /** Lets the worker go, with the images kept; the next ask opens the PDF again. */
  rest(): void;
  close(): void;
}

export interface PdfSource {
  readonly workers: PdfWorkers;
  /** The PDF's file path, Blob/File, or bytes, read anew for each open. */
  readonly file: () => Promise<PdfFileInput | null>;
  /** What the file was found to be when it was last opened, so the first open neither hashes nor samples it. */
  readonly known?: Promise<PdfDocInfo | null>;
  /** The file is still the one the document was opened from, so it opens again on what was found then. */
  readonly unchanged: () => boolean;
  /** Says why the PDF could not be opened again. */
  readonly missingFile: string;
  /** Whether to sample pages for text coverage (defaults to `true`; false when statblocks are not extracted). */
  readonly sampleText?: boolean;
  /** The file is no longer the PDF of the book with this hash: told once each time it goes (`HeldPdf`). */
  readonly lost?: (sha256: string) => void;
  /** Hears how many of the PDF's bytes the first open hashed, of `total`. */
  readonly read?: (bytes: number, total: number) => void;
}

export type DocumentOpening =
  | { readonly kind: 'opened'; readonly document: PdfDocument }
  | Exclude<OpenResult, { readonly kind: 'opened' }>;

/** Opens the PDF in a worker of its own; `null` where its bytes are gone. A PDF that does not open lets its worker go. */
export async function openPdfDocument(source: PdfSource): Promise<DocumentOpening | null> {
  const client = source.workers.create();
  client.start();
  let opened: OpenResult | null;
  try {
    opened = await openBytes(client, source.file, () => source.known ?? null, source.sampleText !== false, source.read);
  } catch (error: unknown) {
    source.workers.release(client);
    throw error;
  }
  if (opened?.kind === 'opened') return { kind: 'opened', document: new WorkerPdfDocument(client, opened.info, source) };
  source.workers.release(client);
  return opened;
}

class WorkerPdfDocument implements PdfDocument {
  private readonly held: HeldPdf;
  private readonly thumbs: ThumbWorkerPool;
  private bitmaps: BitmapCache | null = null;
  private page0: { scale: number; pending: Promise<PageBitmap> | null } | null = null;
  /** Pages whose text layer was requested in the current commit, distinguishing visible renders from preloads. */
  private readonly visiblePages = new Set<number>();
  private readonly pendingPreloads = new Map<string, { promoted: boolean }>();
  private clearingVisible = false;
  /** Extra workers opened for a multi-page token import; `picture(..., side)` stripes pages across them. */
  private pictureWorkers: readonly PdfWorkerClient[] | null = null;
  /** Active per-name layer overrides kept across worker rest/restart cycles. */
  private layerOverrides: Readonly<Record<string, boolean>> = {};
  private revision = 0;
  private readonly renderListeners = new Set<() => void>();

  constructor(client: PdfWorkerClient, readonly info: PdfDocInfo, private readonly source: PdfSource) {
    const { workers, file, missingFile, sampleText, lost } = source;
    this.held = new HeldPdf(client, { workers, file, missingFile, sampleText: sampleText !== false, sha256: info.sha256, known: () => this.known(), lost: () => lost?.(info.sha256), layers: () => this.layerOverrides });
    this.thumbs = new ThumbWorkerPool({ file, known: () => this.known(), workers, layers: () => this.layerOverrides, renderPrimary: (page, scale, signal) => this.draw(page, null, scale, 'preload', signal) });
  }

  pageSize(page: number): PageSize {
    const size = this.info.pages[page];
    return { width: size?.width ?? 0, height: size?.height ?? 0 };
  }

  pageImage(page: number, rect: Rect | null, scale: number, signal: AbortSignal): Promise<PageBitmap> {
    const lane: Lane = rect !== null || this.visiblePages.size === 0 || this.visiblePages.has(page) ? 'render' : 'preload';
    this.bitmaps ??= new BitmapCache(async (at, region, step, stop) => {
      const initial: Lane = region !== null || this.visiblePages.size === 0 || this.visiblePages.has(at) ? 'render' : 'preload';
      const key = region === null && initial === 'preload' ? `${at}:${step}` : null;
      const entry = key ? { promoted: false } : null;
      if (key && entry) this.pendingPreloads.set(key, entry);
      try {
        return await this.ask((client) => client.call({ method: 'render', page: at, rect: region, scale: step }, { lane: entry?.promoted || initial === 'render' || this.visiblePages.has(at) ? 'render' : 'preload', signal: stop }));
      } finally { if (key && this.pendingPreloads.get(key) === entry) this.pendingPreloads.delete(key); }
    });
    const promote = lane === 'render' && rect === null ? (step: number): void => this.promotePage(page, step) : undefined;
    const promise = this.bitmaps.get(page, rect, scale, signal, promote);
    if (page === 0 && rect === null && lane === 'render') {
      const tracked = { scale, pending: promise as Promise<PageBitmap> | null };
      this.page0 = tracked;
      const settled = (): void => { if (this.page0 === tracked) tracked.pending = null; };
      // Not `finally`: it hands a render stopped by its view on to a promise nobody awaits, an unhandled rejection.
      promise.then(settled, settled);
    }
    return promise;
  }

  cachedPageImage(page: number, rect: Rect | null, scale: number): PageBitmap | null { return this.bitmaps?.peek(page, rect, scale) ?? null; }
  cachedAnyPageImage(page: number): PageBitmap | null { return this.bitmaps?.peekAny(page, null) ?? null; }

  regionImage(page: number, rect: Rect, scale: number, draws?: readonly number[]): Promise<PageBitmap> {
    return draws ? this.ask((client) => client.call({ method: 'render', page, rect, scale, draws }, { lane: 'render' })) : this.draw(page, rect, scale);
  }

  pageArt(page: number, area: Rect, framed: Rect, scale: number, onlyArt?: boolean): Promise<PageArt> {
    return this.onPictureWorker(page, (client) => client.call({ method: 'page-art', page, area, framed, scale, ...(onlyArt ? { onlyArt: true } : {}) }, { lane: 'render' }));
  }

  figureName(page: number, rect: Rect, facing: number | null): Promise<string | null> { return this.ask((client) => client.call({ method: 'figure-name', page, rect, facing }, { lane: 'text' })).then(({ name }) => name); }

  async picture(page: number, rect: Rect, side?: number): Promise<ArrayBuffer> {
    if (side === undefined || typeof OffscreenCanvas === 'undefined') return renderPicture(this.draw, { page, rect }, this.pageSize(page), side);
    const spec = pictureSpec({ page, rect }, this.pageSize(page), side);
    const [bytes] = await this.onPictureWorker(page, (client) => client.call({ method: 'render-pictures', page, pictures: [spec] }, { lane: 'render' }));
    if (!bytes) throw new Error('The PDF worker returned no picture.');
    return bytes;
  }

  private onPictureWorker<T>(page: number, call: (client: PdfWorkerClient) => Promise<T>): Promise<T> {
    const worker = this.pictureWorkers?.[page % this.pictureWorkers.length];
    return worker ? (worker === this.pictureWorkers![0] ? this.held.answer(worker, call(worker)) : call(worker)) : this.ask(call);
  }

  async withPictureHelpers<T>(pagesNeeded: number, use: () => Promise<T>): Promise<T> {
    const helpers = pagesNeeded >= 4 ? Math.min(renderHelpers(), pagesNeeded - 1) : 0;
    if (helpers === 0 || this.pictureWorkers !== null) return use();
    const first = await this.held.opened();
    const extra = await openRenderers(helpers, { file: this.source.file, known: () => this.known(), workers: this.source.workers, layers: () => this.layerOverrides });
    if (extra.length === 0) return use();
    this.pictureWorkers = [first, ...extra];
    try { return await use(); } finally {
      this.pictureWorkers = null;
      for (const client of extra) this.source.workers.release(client);
    }
  }

  async pagePicture(page: number, width: number): Promise<ArrayBuffer> {
    if (page === 0 && !this.page0) await afterPanelFrame();
    if (page === 0 && this.page0) {
      const existing = this.bitmaps?.peek(0, null, this.page0.scale) ?? (await this.page0.pending?.catch(() => null)) ?? null;
      const reused = existing ? await scaledCoverPng(existing, width) : null;
      if (reused) return reused;
    }
    return renderPng(this.drawBackground, page, null, width / Math.max(1, this.pageSize(page).width));
  }

  /** `letters`: recognised pages that teach the letters of a Book whose fonts say none. */
  pageText(page: number, letters: OcrTextJson | null = null): Promise<readonly LayerLine[]> { return this.ask((client) => client.call({ method: 'scan-layer', page, letters }, { lane: 'analysis' })); }
  pageLabels(): Promise<readonly string[] | null> { return this.ask((client) => client.call({ method: 'page-labels' }, { lane: 'index' })); }
  imageDraws(page: number): Promise<readonly ImageDraw[]> { return this.ask((client) => client.call({ method: 'image-draws', page }, { lane: 'text' })); }
  indexPages(pages: readonly number[], signal: AbortSignal, budgetMs = 16): Promise<IndexedPageBatch> { return this.ask((client) => client.call({ method: 'index-pages', pages, budgetMs }, { lane: 'index', signal })); }
  layers(): Promise<readonly PdfLayer[]> { return this.ask((client) => client.call({ method: 'layers' }, { lane: 'text' })); }

  async readerPage(page: number): Promise<ReaderPage> {
    this.markVisible(page);
    const client = await this.held.opened();
    // Yield one microtask so visible page renders started in the same React commit enter the worker first.
    await Promise.resolve();
    return this.held.answer(client, client.call({ method: 'reader-page', page }, { lane: 'text' }));
  }

  async setLayerVisible(index: number, visible: boolean): Promise<readonly PdfLayer[]> {
    const next = await this.ask((client) => client.call({ method: 'set-layer', index, visible }, { lane: 'control' }));
    this.layerOverrides = layerOverridesOf(next);
    this.invalidateRenders();
    return next;
  }

  async applyLayerOverrides(overrides: Readonly<Record<string, boolean>>): Promise<readonly PdfLayer[]> {
    this.layerOverrides = overrides;
    const next = await this.ask((client) => client.call({ method: 'apply-layers', layers: overrides }, { lane: 'control' }));
    this.layerOverrides = layerOverridesOf(next);
    this.invalidateRenders();
    return next;
  }

  readonly renderRevision = (): number => this.revision;
  readonly subscribeRenders = (listener: () => void): (() => void) => {
    this.renderListeners.add(listener);
    return () => this.renderListeners.delete(listener);
  };
  private invalidateRenders(): void {
    this.page0 = null;
    this.bitmaps?.clear();
    this.thumbs.invalidate();
    this.revision++;
    for (const listener of this.renderListeners) listener();
  }

  /** A request of the worker that holds the PDF, opened again where it was let go. */
  private async ask<T>(request: (client: PdfWorkerClient) => Promise<T>): Promise<T> {
    const client = await this.held.opened();
    return this.held.answer(client, request(client));
  }

  private markVisible(page: number): void {
    this.visiblePages.add(page);
    if (this.clearingVisible) return;
    this.clearingVisible = true;
    queueMicrotask(() => {
      this.visiblePages.clear();
      this.clearingVisible = false;
    });
  }

  async readPages<T>(signal: AbortSignal, helpers: number, use: (pages: ReaderPages) => Promise<T>): Promise<T> {
    const first = await this.held.opened();
    const renderers = await openRenderers(helpers, { file: this.source.file, known: () => this.known(), workers: this.source.workers });
    try {
      return await use(workerScanPages([first, ...renderers], this.info, signal));
    } finally {
      for (const renderer of renderers) this.source.workers.release(renderer);
    }
  }

  rest(): void { this.page0 = null; this.bitmaps?.clear(); this.thumbs.release(); this.held.release(); }
  close(): void { this.page0 = null; this.bitmaps?.clear(); this.thumbs.close(); this.held.close(); }

  private readonly draw = (page: number, rect: Rect | null, scale: number, lane: Lane = 'render', signal?: AbortSignal): Promise<PageBitmap> => this.ask((client) => client.call({ method: 'render', page, rect, scale }, { lane, ...(signal && { signal }) }));
  readonly pageThumbnail = (page: number, scale: number, signal: AbortSignal): Promise<PageBitmap> => this.thumbs.render(page, scale, signal);
  readonly retainThumbnails = (): (() => void) => this.thumbs.retain();
  readonly thumbnailConcurrency = (): number => this.thumbs.concurrency();
  private readonly drawBackground = (page: number, rect: Rect | null, scale: number): Promise<PageBitmap> => this.draw(page, rect, scale, 'analysis');

  private promotePage(page: number, step: number): void {
    const pending = this.pendingPreloads.get(`${page}:${step}`);
    if (pending) pending.promoted = true;
    const client = this.held.current() as { promote?: PdfWorkerClient['promote'] } | null;
    client?.promote?.((req) => req.method === 'render' && req.page === page && req.rect === null && req.scale === step, 'render');
  }

  /** What the PDF was found to be, while its file has not changed since. */
  private known(): PdfDocInfo | null { return this.source.unchanged() ? this.info : null; }
}
