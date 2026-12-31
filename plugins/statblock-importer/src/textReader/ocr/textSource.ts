import { readingRoute } from '../../scanJob/reading/readingRoute';
import type { PageContent, PdfDocInfo } from '../../source/pdfTypes';
import { alphabetOf, type Alphabet } from '../letters/alphabet';
import { glyphsOf, isUnlettered, MIN_PAGE_GLYPHS } from '../letters/drawnGlyphs';
import { readingsOf } from '../letters/glyphReadings';
import { letteredContent } from '../letters/letteredContent';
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

/** The letters of the Book's letterless fonts, learned from those of the recognised pages that are set in them. */
function lettersIn(pages: TextPages, text: OcrText): Alphabet {
  return alphabetOf(readingsOf(text.pages.flatMap((page) => {
    const glyphs = pages.read(page.page, (content) => (isUnlettered(content) ? glyphsOf(content) : null));
    return glyphs ? [[glyphs, page] as const] : [];
  })));
}

/**
 * The Book's pages with the text of each page our recogniser read in place of its own; `null` changes nothing. A
 * recognised page set in letterless fonts teaches their letters instead, and every page set in them is read by its glyphs.
 */
export function withOcrText(pages: TextPages, text: OcrText | null): TextPages {
  if (!text?.pages.length) return pages;
  const styles = ocrStyles(text);
  const byPage = new Map<number, OcrTextPage>(text.pages.map((page) => [page.page, page]));
  // Learned once a page asks for them: telling reads every recognised page, all of a scanned Book's.
  let letters: Alphabet | null = null;
  const lettered = (content: PageContent): PageContent => {
    if (content.unmapped.length < MIN_PAGE_GLYPHS) return content;
    letters ??= lettersIn(pages, text);
    return letters.size > 0 ? letteredContent(content, letters) : content;
  };
  return {
    count: pages.count,
    read: (page, use) => {
      const recognised = byPage.get(page);
      return pages.read(page, (content) => use(recognised && !isUnlettered(content) ? ocrContent(content, recognised, styles) : lettered(content)));
    },
  };
}
