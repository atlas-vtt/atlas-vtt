import { readingRoute } from '../../scanJob/reading/readingRoute';
import type { PdfDocInfo } from '../../source/pdfTypes';
import type { TextPages } from '../readTextBook';
import { ocrContent } from './ocrContent';
import type { OcrText, OcrTextPage } from './ocrText';
import { ocrStyles } from './ocrStyles';

/**
 * Where a Book's lines come from: the PDF's text layer, or our own recogniser. A Book of scanned
 * pages (`readingRoute`) carries a layer some other tool recognised, drawn invisibly or under the
 * picture; the text pipeline cannot see the first and is misled by the second ("AC 72" for 12), so
 * its pages are recognised by us. A Book with text never is. Measured over the 42 corpus books: the
 * three scanned ones are scans on every page (296, 388 and 389 of each), while the born-digital ones
 * have at most 16 of 50 pages that are one picture with no text drawn over it (art pages), so
 * the Book decides, not each page.
 */

export type TextSource = 'layer' | 'ocr';

export function textSourceOf(info: PdfDocInfo): TextSource {
  return readingRoute(info).kind === 'scan' ? 'ocr' : 'layer';
}

/** The Book's pages with the text of each page our recogniser read in place of its own; `null` changes nothing. */
export function withOcrText(pages: TextPages, text: OcrText | null): TextPages {
  if (!text?.pages.length) return pages;
  const styles = ocrStyles(text);
  const byPage = new Map<number, OcrTextPage>(text.pages.map((page) => [page.page, page]));
  return {
    count: pages.count,
    read: (page, use) => {
      const recognised = byPage.get(page);
      return pages.read(page, (content) => use(recognised ? ocrContent(content, recognised, styles) : content));
    },
  };
}
