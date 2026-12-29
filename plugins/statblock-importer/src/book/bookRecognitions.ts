import { BookRecognition, type RunRecogniser } from '../scanJob/recognition/bookRecognition';
import { PicturedPages } from '../scanJob/recognition/picturedPages';
import type { PdfDocInfo } from '../source/pdfTypes';
import type { RecognitionFiles } from '../store/recognitionFiles';
import type { PdfDocument } from './pdfDocument';
import { renderHelpers } from './workerScanPages';

/** What our recogniser reads of a Book: every page of a scanned one, drawn by its own PDF workers, or of one with text the pictured pages the user boxes. */
export interface BookRecognitions {
  readonly recognition: BookRecognition | null;
  readonly pictured: PicturedPages | null;
}

export function recognitionsOf(readable: 'scan' | 'text' | null, { document, info, files, recogniser }: { readonly document: PdfDocument; readonly info: PdfDocInfo; readonly files: RecognitionFiles; readonly recogniser: (() => RunRecogniser) | undefined }): BookRecognitions {
  const { sha256 } = info;
  if (!recogniser || !readable) return { recognition: null, pictured: null };
  if (readable === 'text') return { recognition: null, pictured: new PicturedPages({ sha256, unlettered: info.textCoverage.unlettered ?? [], files, recogniser }) };
  return {
    recognition: new BookRecognition({
      sha256,
      pageCount: info.pageCount,
      pageWidth: (page) => info.pages[page]?.width ?? 1,
      files,
      pages: (signal, use) => document.readPages(signal, renderHelpers(), (pages) => use((page, width) => pages.renderGray(page, width))),
      recogniser,
    }),
    pictured: null,
  };
}
