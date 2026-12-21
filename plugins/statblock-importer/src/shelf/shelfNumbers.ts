import type { BookSearchIndex } from '../read/bookSearchIndex';
import { offsetNumbers, type PageNumbers } from '../read/pageNumbers';
import { numberedPage, printedOffset } from '../read/printedOffset';
import type { ShelfHeld } from './shelfTypes';

const read = new WeakMap<BookSearchIndex, PageNumbers | null>();

/**
 * A book's pages by the numbers printed on them, for the search of all books: the offset its pages' heads and feet
 * agree on, read off its index once that is read whole (no page is opened for it), every page taken as tall as its
 * first (`height`, in page points); `null` while it is still being read, or where its pages agree on no offset. Read
 * once per index, and only for a book whose results are shown.
 */
export function printedNumbersOf({ book, index }: ShelfHeld, height: number): PageNumbers | null {
  if (index.getProgress().phase !== 'ready') return null;
  const known = read.get(index);
  if (known !== undefined) return known;
  const found = printedOffset(index.indexedPages.flatMap((page) => (page ? [numberedPage(page, height)] : [])));
  const numbers = found ? offsetNumbers(book.pageCount, found.offset) : null;
  read.set(index, numbers);
  return numbers;
}
