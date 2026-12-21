import type { Document, PDFPage, Page } from 'mupdf';
import type { Rect } from '../geometry/rect';
import { coverageOf, looksLikePdf, outlineOf, samplePages, visibleLetters } from './docInfo';
import type { OpenOutcome, OpenRequest, PdfSource } from './PdfSource';
import { originKey, walkGlyphs, type DrawnGlyph } from './mupdfGlyphWalk';
import { resourceImages, withXrefs } from './mupdfImageRefs';
import type { Mupdf } from './mupdfLoader';
import { renderPageGray, renderRegion, renderRegions, type RegionRender } from './mupdfRender';
import { STEXT_OPTIONS, toRect, walkText, type TextWalkResult } from './mupdfText';
import type { GrayImage, LayerLine } from '../scan/scanTypes';
import { LAYER_STEXT_OPTIONS, walkLayerLines } from './mupdfLayer';
import { MupdfLayers } from './mupdfLayers';
import { readPageLabels } from './mupdfPageLabels';
import { pageImageDraws } from './mupdfPictures';
import { renderPictureAlone } from './mupdfPictureAlone';
import { isScannedPage } from './mupdfScanCheck';
import { outlineWithTops, readerPage } from './mupdfReader';
import { readIndexPage } from './mupdfSearchIndex';
import type { RawIndexPage } from '../read/headingDetect';
import { fastPdfPageSizes, pageSizeFromPage } from './mupdfPageSizes';
import { memoryByteSource, PdfSourceGoneError, type PdfByteSource } from './pdfByteSource';
import type { ReaderPage } from '../read/readerTypes';
import type { ImageDraw, PageContent, PdfDocInfo, PdfLayer, RawSpan, RenderedImage, UnmappedGlyph } from './pdfTypes';

/**
 * `PdfSource` on MuPDF. Every page, text page, device and wrapper is destroyed in `finally`.
 *
 * The file stays outside MuPDF's wasm heap: MuPDF reads it through a stream from the bytes in the
 * worker's own memory (`fileStream`). Measured on a book of 255 MB: the heap peaked at
 * 239 MB this way and at 543 MB with the file copied into it, at the same speed. The stream gives
 * MuPDF 32-bit positions, so a file of 2 GiB or more cannot be read (`MAX_FILE_BYTES`).
 */

const UNKNOWN = '\uFFFD';

/** MuPDF's wasm stream passes positions as signed 32-bit integers. */
export const MAX_FILE_BYTES = 2 ** 31 - 1;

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
            const letters = sampled.map((index) => (extractable ? visibleLetters(this.readPage(index)) : 0));
            return { ...coverageOf(sampled, letters), scanned: extractable ? sampled.filter((index) => this.withOpenPage(index, (page) => isScannedPage(this.mupdf, page))) : [] };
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
      const stext = page.toStructuredText(STEXT_OPTIONS);
      let text: TextWalkResult;
      try {
        text = walkText(stext);
      } finally {
        stext.destroy();
      }
      const needsGids = text.spans.some((span) => span.text.includes(UNKNOWN));
      const glyphs = walkGlyphs(this.mupdf, page, { visible: needsGids });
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
    return this.withPage(index, (page) => renderRegion(this.mupdf, page, toRect(page.getBounds()), scale));
  }

  renderRegion(index: number, rect: Rect, scale: number, draws?: readonly number[]): RenderedImage {
    return this.withPage(index, (page) => (draws && renderPictureAlone(this.mupdf, page, rect, scale, draws)) || renderRegion(this.mupdf, page, rect, scale));
  }

  renderRegions(index: number, regions: readonly RegionRender[]): RenderedImage[] {
    return this.withPage(index, (page) => renderRegions(this.mupdf, page, regions));
  }

  renderPageGray(index: number, width: number): GrayImage {
    return this.withPage(index, (page) => renderPageGray(this.mupdf, page, width));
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

  readerPage(index: number): ReaderPage {
    return this.withPage(index, (page) => readerPage(this.doc, page, page instanceof this.mupdf.PDFPage ? page.getTransform() : null));
  }

  pageLabels(): string[] | null {
    return this.withSource(() => readPageLabels(this.mupdf, this.doc));
  }

  imageDraws(index: number): ImageDraw[] {
    return this.withPage(index, (page) => pageImageDraws(this.mupdf, page));
  }

  indexPage(index: number): RawIndexPage {
    return this.withPage(index, (page) => readIndexPage(page));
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
}

function markInvisible(text: TextWalkResult, invisible: ReadonlySet<string>): RawSpan[] {
  if (invisible.size === 0) return [...text.spans];
  return text.spans.map((span) => {
    let hidden = 0;
    for (let i = 0; i < span.text.length; i++) {
      const at = (span.charStart + i) * 2;
      if (invisible.has(originKey(text.origins[at] ?? 0, text.origins[at + 1] ?? 0))) hidden++;
    }
    return hidden * 2 > span.text.length ? { ...span, invisible: true } : span;
  });
}

function unmappedGlyphs(text: TextWalkResult, drawn: readonly DrawnGlyph[]): UnmappedGlyph[] {
  const byOrigin = new Map<string, DrawnGlyph>();
  for (const glyph of drawn) byOrigin.set(originKey(glyph.x, glyph.y), glyph);
  const result: UnmappedGlyph[] = [];
  text.spans.forEach((span, spanIndex) => {
    for (let i = 0; i < span.text.length; i++) {
      if (span.text[i] !== UNKNOWN) continue;
      const at = (span.charStart + i) * 2;
      const glyph = nearGlyph(byOrigin, text.origins[at] ?? 0, text.origins[at + 1] ?? 0);
      if (glyph) result.push({ span: spanIndex, index: i, gid: glyph.gid });
    }
  });
  return result;
}

function nearGlyph(byOrigin: ReadonlyMap<string, DrawnGlyph>, x: number, y: number): DrawnGlyph | undefined {
  for (const dx of [0, -0.1, 0.1]) {
    for (const dy of [0, -0.1, 0.1]) {
      const glyph = byOrigin.get(originKey(x + dx, y + dy));
      if (glyph) return glyph;
    }
  }
  return undefined;
}
