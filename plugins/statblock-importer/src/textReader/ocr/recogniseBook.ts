import type { GrayImage } from '../../scan/scanTypes';
import type { OcrTextPage } from './ocrText';
import { readOcrPage, type PageDrawer, type PageRecogniser } from './readOcrPage';

/**
 * A Book's pages recognised once by our own recogniser, as many at a time as it has workers, going on
 * from the pages recognised before: minutes for a whole book, after which every reading and every
 * step of teaching lays the Book out from what was kept, as fast as a Book with text.
 */

export interface BookToRecognise {
  readonly pageCount: number;
  pageWidth(page: number): number;
  readonly draw: PageDrawer;
  readonly recogniser: PageRecogniser;
  /** Whether the numbers of a page are looked at again; every page's where not given. */
  readonly checksNumbers?: (page: number) => boolean;
  /** How many pages are drawn and recognised at once: the recogniser's workers, as many page pictures are held. */
  readonly pagesInFlight: number;
  /** The pages recognised before, which are not recognised again. */
  readonly done: ReadonlySet<number>;
  readonly signal: AbortSignal;
  /** Hears each page as it is recognised. */
  onPage(page: OcrTextPage): void;
  /** Keeps the pages heard of so far, now and then and once more at the end; stopping keeps what was done. */
  keep(): Promise<void>;
}

/** Pages recognised between two keeps. */
const KEEP_EVERY = 20;

export async function recogniseBook(book: BookToRecognise): Promise<void> {
  const waiting = Array.from({ length: book.pageCount }, (_, page) => page).filter((page) => !book.done.has(page));
  let sinceKept = 0;
  const worker = async (): Promise<void> => {
    for (let page = waiting.shift(); page !== undefined; page = waiting.shift()) {
      book.signal.throwIfAborted();
      const { recogniser, checksNumbers } = book;
      const reader = checksNumbers?.(page) === false ? { recognisePage: (image: GrayImage) => recogniser.recognisePage(image) } : recogniser;
      book.onPage(await readOcrPage(page, book.pageWidth(page), book.draw, reader));
      if (++sinceKept >= KEEP_EVERY) {
        sinceKept = 0;
        await book.keep();
      }
    }
  };
  try {
    await Promise.all(Array.from({ length: Math.max(1, book.pagesInFlight) }, worker));
  } finally {
    if (sinceKept > 0) await book.keep();
  }
}
