import type { PageArt } from '../cutOut/cutOut';
import { pageArt } from '../cutOut/page/pageArt';
import type { Document, PDFPage, Page } from 'mupdf';
import type { Rect } from '../geometry/rect';
import { coverageOf, looksLikePdf, outlineOf, samplePages } from './docInfo';
import { MIN_PAGE_LETTERS, type OpenOutcome, type OpenRequest, type PageText, type PdfSource } from './PdfSource';
import { markInvisible, unmappedGlyphs, walkGlyphs, withoutNumbers } from './mupdfGlyphWalk';
import { resourceImages, withXrefs } from './mupdfImageRefs';
import type { Mupdf } from './mupdfLoader';
import { renderPageGray, renderRegion, renderRegions, type RegionRender } from './mupdfRender';
import { NAMELESS_STEXT_OPTIONS, STEXT_OPTIONS, toRect, walkText, type TextWalkResult } from './mupdfText';
import type { GrayImage, LayerLine } from '../scan/scanTypes';
import { LAYER_STEXT_OPTIONS, walkLayerLines } from './mupdfLayer';
import { MupdfLayers } from './mupdfLayers';
import { readPageLabels } from './mupdfPageLabels';
import { pageImageDraws, type DrawDetails } from './mupdfPictures';
import { renderPictureShown } from './mupdfPictureShown';
import { samplePageCoverage, type PageCoverageSample } from './mupdfScanCheck';
import { outlineWithTops, readerPage } from './mupdfReader';
import { readIndexPage } from './mupdfSearchIndex';
import type { RawIndexPage } from '../read/headingDetect';
import { fastPdfPageSizes, pageSizeFromPage } from './mupdfPageSizes';
import { memoryByteSource, PdfSourceGoneError, type PdfByteSource } from './pdfByteSource';
import type { ReaderPage } from '../read/readerTypes';
import type { ImageDraw, PageContent, PdfDocInfo, PdfLayer, RenderedImage } from './pdfTypes';

/**
 * `PdfSource` on MuPDF. Every page, text page, device and wrapper is destroyed in `finally`.
 *
 * The file stays outside MuPDF's wasm heap: MuPDF reads it through a stream from the bytes in the
 * worker's own memory (`fileStream`). Measured on a book of 255 MB: the heap peaked at
 * 239 MB this way and at 543 MB with the file copied into it, at the same speed. The stream gives
 * MuPDF 32-bit positions, so a file of 2 GiB or more cannot be read (`MAX_FILE_BYTES`).
 */

const UNKNOWN = '\uFFFD';

function textOf({ letters, nameless, scanned }: PageCoverageSample): PageText {
  if (scanned) return 'none';
  return letters >= MIN_PAGE_LETTERS ? 'text' : nameless >= MIN_PAGE_LETTERS ? 'unlettered' : 'none';
}

/** MuPDF's wasm stream passes positions as signed 32-bit integers. */
export const MAX_FILE_BYTES = 2 ** 31 - 1;
/**
 * Share of MuPDF's default 256 MiB resource store kept after a raster render (~38 MiB): holds hot
 * fonts, page backdrops and the current page's decoded images while keeping WASM linear memory from
 * ballooning across long scroll sessions (258 MiB -> 121 MiB measured on a 126 MiB RPG PDF).
 */
const RENDER_STORE_PERCENT = 15;

function byteStream(mupdf: Mupdf, source: PdfByteSource): InstanceType<Mupdf['Stream']> {
  return new mupdf.Stream({
    fileSize: (): number => source.byteLength,
    read(memory: Uint8Array, offset: number, length: number, position: number): number {
      return source.read(memory, offset, length, position);
    },
    close(): void {},
  });
}

function pdfHead(source: PdfByteSource): Uint8Array {
  const head = new Uint8Array(Math.min(1024, source.byteLength));
  const got = source.read(head, 0, head.byteLength, 0);
  const error = source.takeError();
  if (error) throw error;
  return got >= 0 ? head.subarray(0, got) : new Uint8Array(0);
}

export function openMupdf(mupdf: Mupdf, request: OpenRequest): OpenOutcome {
  const byteSource = request.bytes instanceof Uint8Array ? memoryByteSource(request.bytes) : request.bytes;
  byteSource.prepare();
  try {
    if (!looksLikePdf(pdfHead(byteSource))) return { kind: 'not-pdf' };
    let doc: Document;
    const stream = byteStream(mupdf, byteSource);
    try {
      doc = mupdf.Document.openDocument(stream, 'application/pdf');
    } catch (error: unknown) {
      const ioError = byteSource.takeError();
      if (ioError instanceof PdfSourceGoneError) throw ioError;
      return { kind: 'damaged', message: error instanceof Error ? error.message : String(error) };
    } finally {
      stream.destroy();
    }
    try {
      if (doc.needsPassword()) {
        if (request.password === undefined) {
          doc.destroy();
          return { kind: 'password-required' };
        }
        if (doc.authenticatePassword(request.password) === 0) {
          doc.destroy();
          return { kind: 'password-wrong' };
        }
      }
      return { kind: 'opened', source: new MupdfSource(mupdf, doc, byteSource, request.sha256, request.known ?? null, request.sampleText !== false) };
    } catch (error: unknown) {
      doc.destroy();
      const ioError = byteSource.takeError();
      if (ioError instanceof PdfSourceGoneError) throw ioError;
      return { kind: 'damaged', message: error instanceof Error ? error.message : String(error) };
    }
  } finally {
    byteSource.idle();
  }
}

class MupdfSource implements PdfSource {
  private readonly ocgs: MupdfLayers;

  constructor(
    private readonly mupdf: Mupdf,
    private readonly doc: Document,
    private readonly byteSource: PdfByteSource,
    private readonly sha256: string,
    private summary: PdfDocInfo | null,
    private readonly sampleText: boolean,
  ) {
    this.ocgs = new MupdfLayers(mupdf, doc);
  }

  info(): PdfDocInfo {
    if (this.summary) return this.summary;
    return this.withSource(() => {
      const pageCount = this.doc.countPages();
      const pages = fastPdfPageSizes(this.mupdf, this.doc, pageCount) ?? Array.from({ length: pageCount }, (_, i) => this.withOpenPage(i, (page) => pageSizeFromPage(page)));
      const extractable = this.mayExtract();
      const textCoverage = this.sampleText
        ? (() => {
            const sampled = samplePages(pageCount);
            if (!extractable) return { ...coverageOf(sampled, sampled.map(() => 0)), scanned: [], unlettered: [] };
            const letters: number[] = [];
            const scanned: number[] = [];
            const unlettered: number[] = [];
            for (const index of sampled) {
              const sample = this.withOpenPage(index, (page) => samplePageCoverage(this.mupdf, page, MIN_PAGE_LETTERS));
              letters.push(sample.letters);
              if (sample.scanned) scanned.push(index);
              if (textOf(sample) === 'unlettered') unlettered.push(index);
            }
            return { ...coverageOf(sampled, letters), scanned, unlettered };
          })()
        : { sampled: [], withText: [], kind: 'all' as const };
      const encryption = this.doc.getMetaData('encryption') ?? 'None';
      const title = this.doc.getMetaData('info:Title')?.trim() ?? '';
      this.summary = {
        sha256: this.sha256,
        byteLength: this.byteSource.byteLength,
        pageCount,
        pages,
        outline: outlineOf(outlineWithTops(this.doc, this.doc.loadOutline()), pageCount),
        encryption: encryption === 'None' ? null : encryption,
        mayExtract: extractable,
        textCoverage,
        title: title || null,
      };
      return this.summary;
    });
  }

  page(index: number): PageContent {
    return this.withSource(() => this.readPage(index));
  }

  private readPage(index: number): PageContent {
    return this.withOpenPage(index, (page) => {
      const textWith = (options: string): TextWalkResult => {
        const stext = page.toStructuredText(options);
        try {
          return walkText(stext);
        } finally {
          stext.destroy();
        }
      };
      const lettered = textWith(STEXT_OPTIONS);
      const needsGids = lettered.spans.some((span) => span.text.includes(UNKNOWN));
      const glyphs = walkGlyphs(this.mupdf, page, { visible: needsGids });
      const unlettered = needsGids && textOf(samplePageCoverage(this.mupdf, page, MIN_PAGE_LETTERS)) === 'unlettered';
      const text = unlettered ? withoutNumbers(textWith(NAMELESS_STEXT_OPTIONS), glyphs.drawn) : lettered;
      const size = pageSizeFromPage(page);
      return {
        index,
        width: size.width,
        height: size.height,
        fonts: text.fonts,
        spans: markInvisible(text, glyphs.invisible),
        quads: text.quads,
        unmapped: needsGids ? unmappedGlyphs(text, glyphs.drawn) : [],
        images: page instanceof this.mupdf.PDFPage ? withXrefs(text.images, resourceImages(page)) : text.images.map((image) => ({ ...image, xref: null })),
        vectors: text.vectors,
      };
    });
  }

  renderPage(index: number, scale: number): RenderedImage {
    return this.renderAndTrim(index, (page) => renderRegion(this.mupdf, page, toRect(page.getBounds()), scale));
  }

  renderRegion(index: number, rect: Rect, scale: number, draws?: readonly number[]): RenderedImage {
    return this.renderAndTrim(index, (page) => (draws && renderPictureShown(this.mupdf, page, rect, scale, draws)) || renderRegion(this.mupdf, page, rect, scale));
  }

  pageArt(index: number, area: Rect, framed: Rect, scale: number, onlyArt = false): PageArt {
    return this.renderAndTrim(index, (page) => pageArt(this.mupdf, page, area, framed, scale, onlyArt));
  }

  renderRegions(index: number, regions: readonly RegionRender[]): RenderedImage[] {
    return this.renderAndTrim(index, (page) => renderRegions(this.mupdf, page, regions));
  }

  renderPageGray(index: number, width: number): GrayImage {
    return this.renderAndTrim(index, (page) => renderPageGray(this.mupdf, page, width));
  }

  pageText(index: number): PageText {
    return textOf(this.withSource(() => this.withOpenPage(index, (page) => samplePageCoverage(this.mupdf, page, MIN_PAGE_LETTERS))));
  }

  layerLines(index: number): LayerLine[] {
    return this.withPage(index, (page) => {
      const stext = page.toStructuredText(LAYER_STEXT_OPTIONS);
      try {
        return walkLayerLines(stext);
      } finally {
        stext.destroy();
      }
    });
  }

  readerPage(index: number, extractText = true): ReaderPage {
    return this.withPage(index, (page) => readerPage(this.doc, page, page instanceof this.mupdf.PDFPage ? page.getTransform() : null, extractText));
  }

  pageLabels(): string[] | null {
    return this.withSource(() => readPageLabels(this.mupdf, this.doc));
  }

  imageDraws(index: number): ImageDraw[] {
    return this.withPage(index, (page) => {
      const details: DrawDetails[] = [];
      return pageImageDraws(this.mupdf, page, details).map((draw, at) => (details[at]?.masked ? { ...draw, masked: true as const } : draw));
    });
  }

  indexPage(index: number): RawIndexPage {
    return this.withPage(index, (page) => readIndexPage(page));
  }

  indexPages(pages: readonly number[], budgetMs: number): readonly { readonly page: number; readonly data: RawIndexPage }[] {
    return this.withSource(() => {
      const started = performance.now();
      const out: { page: number; data: RawIndexPage }[] = [];
      for (const page of pages) {
        try {
          out.push({ page, data: this.withOpenPage(page, (loaded) => readIndexPage(loaded)) });
        } catch (error: unknown) {
          if (error instanceof PdfSourceGoneError) throw error;
          out.push({ page, data: { height: 0, lines: [] } });
        }
        if (budgetMs > 0 && performance.now() - started >= budgetMs) break;
      }
      return out;
    });
  }

  layers(): PdfLayer[] {
    return this.withSource(() => this.ocgs.list());
  }

  setLayerVisible(index: number, visible: boolean): PdfLayer[] {
    return this.withSource(() => this.ocgs.setVisible(index, visible));
  }

  applyLayerOverrides(overrides: Readonly<Record<string, boolean>>): PdfLayer[] {
    return this.withSource(() => this.ocgs.applyOverrides(overrides));
  }

  close(): void {
    this.doc.destroy();
    this.byteSource.close();
    this.mupdf.emptyStore();
  }

  private mayExtract(): boolean {
    return this.doc.hasPermission('copy');
  }

  private withSource<T>(run: () => T): T {
    this.byteSource.prepare();
    try {
      return run();
    } catch (error: unknown) {
      const ioError = this.byteSource.takeError();
      if (ioError) throw ioError;
      throw error;
    } finally {
      this.byteSource.idle();
    }
  }

  private withOpenPage<T>(index: number, read: (page: Page | PDFPage) => T): T {
    const page = this.doc.loadPage(index);
    try {
      return read(page);
    } finally {
      page.destroy();
    }
  }

  private withPage<T>(index: number, read: (page: Page | PDFPage) => T): T {
    return this.withSource(() => this.withOpenPage(index, read));
  }

  private renderAndTrim<T>(index: number, render: (page: Page | PDFPage) => T): T {
    try {
      return this.withPage(index, render);
    } finally {
      this.mupdf.shrinkStore?.(RENDER_STORE_PERCENT);
    }
  }
}
