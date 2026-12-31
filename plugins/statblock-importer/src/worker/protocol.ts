import type { OcrTextJson } from '../textReader/ocr/ocrText';
import type { PageArt } from '../cutOut/cutOut';
import type { Rect } from '../geometry/rect';
import type { GrayImage, LayerLine } from '../scan/scanTypes';
import type { PdfFileInput } from '../source/pdfByteSource';
import type { ImageDraw, PdfDocInfo, PdfLayer } from '../source/pdfTypes';
import type { ReaderPage } from '../read/readerTypes';
import type { RawIndexPage } from '../read/headingDetect';
import type { TeachingStep } from '../teach/bookTeaching';
import type { TextBookReading, TextBookRequest, TextStep } from '../textReader/readTextBook';
import type { TextTeaching } from '../textReader/teach/teachBook';

export type { PdfFileInput } from '../source/pdfByteSource';

/** Messages between `PdfWorkerClient` (main thread) and `pdfWorker` (the worker). */

export interface RegionSpec {
  readonly rect: Rect;
  readonly scale: number;
}

/** One square crop rendered and encoded to PNG inside the PDF worker, transparent outside `rect`. */
export interface PictureSpec {
  readonly rect: Rect;
  readonly scale: number;
  readonly width: number;
  readonly height: number;
  readonly x: number;
  readonly y: number;
}

export type WorkerRequest =
  /** `file`: a local file path, a Blob/File, or bytes handed over to the worker. `known`: what the same file was found to be before, so it is neither hashed nor sampled again. */
  | { readonly method: 'open'; readonly file: PdfFileInput; readonly password?: string; readonly known?: PdfDocInfo | null; readonly sampleText?: boolean; readonly layers?: Readonly<Record<string, boolean>> }
  | { readonly method: 'close' }
  /** With `draws`, a picture alone: only those images of the region (`PdfSource.renderRegion`). */
  | { readonly method: 'render'; readonly page: number; readonly rect: Rect | null; readonly scale: number; readonly draws?: readonly number[] }
  /** Several regions of one page rendered together through one MuPDF display list. */
  | { readonly method: 'render-regions'; readonly page: number; readonly regions: readonly RegionSpec[] }
  /** One or more token crops of a page rendered through one display list and encoded to PNG in the worker. */
  | { readonly method: 'render-pictures'; readonly page: number; readonly pictures: readonly PictureSpec[] }
  | { readonly method: 'figure-name'; readonly page: number; readonly rect: Rect; readonly facing: number | null }
  /** What the page itself says of the figure framed in a part of it, for cutting it out: its pixels are transferred. */
  | { readonly method: 'page-art'; readonly page: number; readonly area: Rect; readonly framed: Rect; readonly scale: number; readonly onlyArt?: boolean }
  /** The book read by its text in one go; it reports each step (`TextStep`) as it comes to it. */
  | ({ readonly method: 'read-text' } & TextBookRequest)
  /**
   * What `teaching` taught of the book, on the lines its last reading by text laid out (laid out again first, step by
   * step, where the worker holds none, or holds them without the pages recognised since).
   */
  | ({ readonly method: 'teach-text'; readonly teaching: TeachingStep } & TextBookRequest)
  /** Which of these zero-based pages show no text to read them by, and what to recognise for the letters of those whose fonts say none. */
  | { readonly method: 'pages-without-text'; readonly pages: readonly number[] }
  /** A page's text layer, hidden text included, as lines of words in page points; one whose fonts say no letters by those `letters` teaches. */
  | { readonly method: 'scan-layer'; readonly page: number; readonly letters?: OcrTextJson | null }
  /** What the book's reader draws over a page. */
  | { readonly method: 'reader-page'; readonly page: number }
  /** The labels the PDF gives its pages; `null` where it gives none. */
  | { readonly method: 'page-labels' }
  /** The images the page draws, for the pictures the GM may show the players by one press. */
  | { readonly method: 'image-draws'; readonly page: number }
  /** A whole page as luminance, `width` pixels wide; its pixels are transferred. */
  | { readonly method: 'scan-gray'; readonly page: number; readonly width: number }
  /** Reads a time-bounded slice of `pages` for the book search index; stops early once `budgetMs` elapses. */
  | { readonly method: 'index-pages'; readonly pages: readonly number[]; readonly budgetMs?: number }
  /** Optional content groups (PDF layers) of the open document. */
  | { readonly method: 'layers' }
  /** Toggles one PDF layer by index and returns the updated layer list. */
  | { readonly method: 'set-layer'; readonly index: number; readonly visible: boolean }
  /** Applies name-keyed layer overrides (omitted names return to PDF defaults) and returns the updated list. */
  | { readonly method: 'apply-layers'; readonly layers: Readonly<Record<string, boolean>> };

export type OpenResult =
  | { readonly kind: 'opened'; readonly info: PdfDocInfo }
  | { readonly kind: 'password-required' | 'password-wrong' | 'not-pdf' }
  | { readonly kind: 'damaged'; readonly message: string }
  | { readonly kind: 'too-large'; readonly limit: number };

/** A render: an `ImageBitmap` in a browser, raw pixels where there is none (Node tests). */
export interface PageBitmap {
  readonly width: number;
  readonly height: number;
  readonly bitmap: ImageBitmap | null;
  readonly rgba: Uint8ClampedArray | null;
}

/** A step of teaching, and the pages passed over where the book was laid out again for it. */
export interface TeachReply extends TextTeaching {
  readonly skipped: readonly number[];
}

export interface CloseResult {
  readonly wasmBytes: number;
}

/** Those of the pages asked about that are pictures, or show next to nothing. */
export interface PagesWithoutText {
  readonly pictured: readonly number[];
  /** The Book's pages to recognise for the letters of its fonts; none where the pages asked about say theirs. */
  readonly learning: readonly number[];
}

export interface IndexedPageEntry {
  readonly page: number;
  readonly data: RawIndexPage;
}

export interface IndexedPageBatch {
  readonly pages: readonly IndexedPageEntry[];
}

export interface WorkerResults {
  open: OpenResult;
  close: CloseResult;
  render: PageBitmap;
  'render-regions': PageBitmap[];
  'render-pictures': ArrayBuffer[];
  'page-art': PageArt;
  'figure-name': { readonly name: string | null };
  'read-text': TextBookReading;
  'teach-text': TeachReply;
  'pages-without-text': PagesWithoutText;
  'scan-layer': LayerLine[];
  'scan-gray': GrayImage;
  'reader-page': ReaderPage;
  'image-draws': ImageDraw[];
  'page-labels': string[] | null;
  'index-pages': IndexedPageBatch;
  layers: PdfLayer[];
  'set-layer': PdfLayer[];
  'apply-layers': PdfLayer[];
}

export type WorkerMethod = WorkerRequest['method'];

export interface RequestMessage {
  readonly id: number;
  readonly request: WorkerRequest;
}

/** Where a request that reports its steps has come to: the reading by text and the teaching do. */
export type WorkerProgress = TextStep;

/** The requests that report their steps, which run beside the others. */
export const STEPPING_METHODS: ReadonlySet<WorkerMethod> = new Set(['read-text', 'teach-text']);

/** How long a request may give no sign before it counts as hung: by default, and from a step over the whole book. */
export const HANG_MS = 10_000;
export const BOOK_HANG_MS = 120_000;

export type ErrorKind = 'no-document' | 'no-extraction' | 'page-failed' | 'file-gone' | 'internal';

/**
 * That the worker began the request (`started`); a step it comes to (`progress`), which may take up to `hangMs`; how
 * many of the PDF's bytes an open has hashed (`read`); then its answer.
 */
export type ResponseMessage =
  | { readonly id: number; readonly started: true }
  | { readonly id: number; readonly progress: WorkerProgress; readonly hangMs: number }
  | { readonly id: number; readonly read: number; readonly total: number }
  | { readonly id: number; readonly ok: true; readonly result: WorkerResults[WorkerMethod] }
  | { readonly id: number; readonly ok: false; readonly kind: ErrorKind; readonly message: string };

/** `interrupted`: the worker was started again for another task's sake, so this one can be asked for again as it was. */
export class WorkerTaskError extends Error {
  constructor(readonly kind: ErrorKind | 'hung' | 'aborted' | 'disposed' | 'crashed' | 'interrupted', message: string) {
    super(message);
    this.name = 'WorkerTaskError';
  }
}

/**
 * The task ended because it was told to stop (its signal), its PDF reader was closed, or its PDF is no longer where it
 * was (its book then shows that it is missing): no failure to tell of.
 */
export function stoppedTask(error: unknown): boolean {
  return error instanceof WorkerTaskError && (error.kind === 'aborted' || error.kind === 'disposed' || error.kind === 'file-gone');
}
