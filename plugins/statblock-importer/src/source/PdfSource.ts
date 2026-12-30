import type { PageArt } from '../cutOut/cutOut';
import type { Rect } from '../geometry/rect';
import type { GrayImage, LayerLine } from '../scan/scanTypes';
import type { ReaderPage } from '../read/readerTypes';
import type { RawIndexPage } from '../read/headingDetect';
import type { PdfByteSource } from './pdfByteSource';
import type { ImageDraw, PageContent, PdfDocInfo, PdfLayer, RenderedImage } from './pdfTypes';

/**
 * The seam between the pipeline and a PDF engine. MuPDF implements it (`mupdfSource.ts`); PDFium
 * could, should MuPDF ever have to go. Every method is synchronous because the engines are, and
 * every call frees what the engine allocated before it returns.
 */
export interface PdfSource {
  info(): PdfDocInfo;
  /** Text, images and vector shapes of one page. Throws when the page cannot be read. */
  page(index: number): PageContent;
  /** The whole page on white, `scale` pixels per point. */
  renderPage(index: number, scale: number): RenderedImage;
  /**
   * A region of the page on white, `scale` pixels per point. With `draws`, a picture alone: only those of the page's
   * images (their places in `imageDraws`), laid on a backdrop where they leave much of it transparent
   * (`renderPictureShown`); the region on white where none of them is drawn.
   */
  renderRegion(index: number, rect: Rect, scale: number, draws?: readonly number[]): RenderedImage;
  /** What the page itself says of the figure `framed` in `area` of it, for cutting it out. */
  pageArt?(index: number, area: Rect, framed: Rect, scale: number, onlyArt?: boolean): PageArt;
  /** Several regions of one page on white, sharing one page parse when the engine supports it. */
  renderRegions?(index: number, regions: readonly { readonly rect: Rect; readonly scale: number }[]): RenderedImage[];
  /** The whole page on white as luminance, `width` pixels wide. */
  renderPageGray(index: number, width: number): GrayImage;
  /** The page's whole text layer, hidden text included, as lines of words in page points. */
  layerLines(index: number): LayerLine[];
  /** What the page has to be read by. */
  pageText(index: number): PageText;
  /** What the book's reader draws over the page: its text with a box per character, its links, its matrix from user space. */
  readerPage(index: number, extractText?: boolean): ReaderPage;
  /** The labels the PDF gives its pages, one per page; `null` where it gives none. */
  pageLabels?(): string[] | null;
  /** The images the page draws, in drawing order, where each lands and what of it shows. */
  imageDraws?(index: number): ImageDraw[];
  /** Compact page lines with font sizes, weights and bounding boxes for building the book search index. */
  indexPage?(index: number): RawIndexPage;
  /** Reads a time-bounded slice of `pages` for the search index under one byte-source session. */
  indexPages?(pages: readonly number[], budgetMs: number): readonly { readonly page: number; readonly data: RawIndexPage }[];
  /** Optional content groups (PDF layers) of the document, skipping unnamed internal layers. */
  layers?(): PdfLayer[];
  /** Changes one layer's visibility (`index` from `layers()`) and returns the updated layer list. */
  setLayerVisible?(index: number, visible: boolean): PdfLayer[];
  /** Applies per-name layer visibility overrides (absent names return to PDF defaults) and returns the updated list. */
  applyLayerOverrides?(overrides: Readonly<Record<string, boolean>>): PdfLayer[];
  close(): void;
}

export type OpenOutcome =
  | { readonly kind: 'opened'; readonly source: PdfSource }
  | { readonly kind: 'password-required' }
  | { readonly kind: 'password-wrong' }
  | { readonly kind: 'not-pdf' }
  | { readonly kind: 'damaged'; readonly message: string };

export interface OpenRequest {
  readonly bytes: Uint8Array | PdfByteSource;
  readonly sha256: string;
  readonly password?: string;
  /** What the same file was found to be before, taken for its summary. */
  readonly known?: PdfDocInfo | null;
  /** Whether to sample pages for text coverage (needed only when extracting statblocks; defaults to `true`). */
  readonly sampleText?: boolean;
}

/** Text of its own; glyphs in fonts that say none of their letters; or none: it is one picture, or next to nothing is written on it. */
export type PageText = 'text' | 'unlettered' | 'none';

/** A page counts as having text when its visible spans hold at least this many letters. */
export const MIN_PAGE_LETTERS = 20;

/** Pages looked at to tell whether a file has a text layer at all. */
export const COVERAGE_SAMPLES = 20;
