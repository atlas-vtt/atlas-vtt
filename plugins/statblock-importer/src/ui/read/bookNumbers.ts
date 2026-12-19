import type { BookSession } from '../../book/BookSession';
import { fileNumbers, labelNumbers, offsetNumbers, type PageNumbers } from '../../read/pageNumbers';
import { printedOffset, type NumberedPage } from '../../read/printedOffset';
import type { IndexedPage } from '../../read/searchSnippets';
import { lineRectOf } from '../../read/searchSnippets';

/**
 * A book's page numbers as they come to be known, kept for the book while the plugin runs: by the file's count at
 * first; by the PDF's labels as soon as its worker has read them (after the pages first shown are drawn); else by the
 * offset its pages' heads and feet agree on, read off the search index's pass over its text as that pass goes (no page
 * is read for it alone), settled once the pass is done.
 */

/** Pages printing a number in their head or foot before an offset is taken during the index's pass. */
const EARLY_PAGES = 16;
/** Between two readings of the index's pages while its pass goes on. */
const EVERY_MS = 500;

/** The index's page as the offset is read off it: its lines' text and boxes. */
function numberedOf(page: IndexedPage, height: number): NumberedPage {
  const { text } = page.folded;
  const lines = Array.from({ length: page.lineCount }, (_, line) => {
    const start = page.lineStarts[line] ?? 0;
    const end = line + 1 < page.lineCount ? (page.lineStarts[line + 1] ?? text.length) - 1 : text.length;
    const rect = lineRectOf(page.rects, line);
    return rect ? { text: text.slice(start, end), rect } : null;
  }).filter((line) => line !== null);
  return { page: page.page, height, lines };
}

class BookNumbers {
  private numbers: PageNumbers;
  /** What the numbers are: `file`, `labels`, or the offset taken. */
  private kind = 'file';
  private settled = false;
  private started = false;
  private readAt = Number.NEGATIVE_INFINITY;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly job: BookSession, private readonly pageCount: number) {
    this.numbers = fileNumbers(pageCount);
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    this.start();
    return () => this.listeners.delete(listener);
  };

  readonly getSnapshot = (): PageNumbers => this.numbers;

  private set(numbers: PageNumbers, kind: string, settled: boolean): void {
    this.settled = settled;
    if (kind === this.kind) return;
    this.kind = kind;
    this.numbers = numbers;
    for (const listener of this.listeners) listener();
  }

  private start(): void {
    if (this.started) return;
    this.started = true;
    const { document } = this.job;
    // A session made for a test of something else may hold no index.
    const searchIndex = this.job.searchIndex as BookSession['searchIndex'] | undefined;
    const fromIndex = (): void => {
      if (this.settled || !searchIndex) return;
      const { phase } = searchIndex.getProgress();
      const done = phase === 'ready';
      if (phase === 'scanned' || phase === 'restricted') return;
      const now = performance.now();
      if (!done && now - this.readAt < EVERY_MS) return;
      this.readAt = now;
      const pages = searchIndex.indexedPages.flatMap((page) => (page ? [numberedOf(page, document.pageSize(page.page).height)] : []));
      const found = printedOffset(pages);
      if (found && (done || found.printing >= EARLY_PAGES)) this.set(offsetNumbers(this.pageCount, found.offset), `offset ${found.offset}`, done);
      else if (done) this.set(fileNumbers(this.pageCount), 'file', true);
    };
    const off = searchIndex?.subscribe(fromIndex) ?? ((): void => undefined);
    const labels = document.pageLabels?.() ?? Promise.resolve(null);
    labels.then((found) => {
      const numbers = found ? labelNumbers(found) : null;
      if (numbers?.source === 'labels') {
        off();
        this.set(numbers, 'labels', true);
      } else fromIndex();
    }, () => fromIndex());
  }
}

const books = new WeakMap<BookSession, BookNumbers>();

/** The page numbers of the book `job` holds, followed as they come to be known. */
export function bookNumbers(job: BookSession, pageCount: number): Pick<BookNumbers, 'subscribe' | 'getSnapshot'> {
  let numbers = books.get(job);
  if (!numbers) {
    numbers = new BookNumbers(job, pageCount);
    books.set(job, numbers);
  }
  return numbers;
}
