import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { commands, page, userEvent } from 'vitest/browser';
import '../../styles/importer.scss';
import type { BookSession } from '../../src/book/BookSession';
import { WORDS } from '../support/searchBook';
import { browserShelf, storedIndexOf, TITLES, type ShelfBookOf } from '../support/searchShelf';
import { openSearchBook, readySearchPdf, settle, typeSearch, unacted, type SearchPdf } from '../support/searchStage';
import type { ToolBook } from '../support/toolBook';

/**
 * The search of all books over a library of twenty books of 320 pages each, their indexes kept on disk, in the real
 * panel in Chromium: how long the indexes take to come into memory, how soon after the last key the first book
 * answers and when all have, what is held meanwhile, and that no task of it blocks the page for 50 ms. What was
 * measured is written beside the screenshots.
 */

const BOOKS = 20;
/** The first books' answers are on screen this soon after the last key. */
const FIRST_MS = 150;

let book: ToolBook | null = null;
let pdf: SearchPdf | null = null;
let library: ShelfBookOf[] = [];
let release: (() => void) | null = null;

beforeAll(async () => {
  await page.viewport(1280, 800);
  pdf = await readySearchPdf();
  const stored = await storedIndexOf(pdf);
  library = Array.from({ length: BOOKS }, (_, at) => (at === 0
    ? { title: TITLES[0], sha256: pdf?.sha256 ?? '', pageCount: 320, stored: null }
    : { title: TITLES[at] ?? `Book ${at}`, sha256: `book-${at}`, pageCount: 320, stored }));
}, 240_000);

afterEach(async () => {
  release?.();
  release = null;
  await book?.unmount();
  book = null;
});

interface Answered {
  /** From the last key to the first other book on screen; `null` where none came. */
  readonly first: number | null;
  /** From the last key to the last change of the count of results, this book's and the others'. */
  readonly all: number | null;
  /** The results counted in the end. */
  readonly results: number;
}

/** Types `query` anew and times the other books' answers from its last key. */
async function answered(host: HTMLElement, query: string): Promise<Answered> {
  let lastKey = 0;
  let first = 0;
  let last = 0;
  let counted = '';
  const key = (): void => {
    lastKey = performance.now();
    first = 0;
    last = 0;
  };
  document.addEventListener('keydown', key, true);
  const seen = new MutationObserver(() => {
    const now = performance.now();
    // The other books answer before this book's own text is searched: their rows are the list's first.
    if (first === 0 && host.querySelector('.asi-book-find__hit[data-kind="book"]') && !host.querySelector('.asi-book-find__results[data-stale]')) first = now;
    const count = host.querySelector('.asi-book-find__count')?.textContent ?? '';
    if (count !== counted) {
      counted = count;
      last = now;
    }
  });
  seen.observe(host, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['data-stale'] });
  await typeSearch(host, query, 1500);
  seen.disconnect();
  document.removeEventListener('keydown', key, true);
  return { first: first === 0 ? null : Math.round(first - lastKey), all: last === 0 ? null : Math.round(last - lastKey), results: Number(/of ([\d,]+)/.exec(counted)?.[1]?.replace(/,/g, '') ?? 0) };
}

describe('the search of all books over twenty books', () => {
  it('has the first books\' answers on screen within 150 ms of the last key, and blocks the page for no long task', () => unacted(async () => {
    if (!pdf) throw new Error('no book');
    let session: BookSession | null = null;
    const { shelf } = browserShelf(library, () => session);
    release = () => shelf.release();
    const opened = await openSearchBook(pdf, { mode: 'floating', width: 1100, height: 700, page: 3, shelf: () => shelf });
    session = opened.job;
    book = opened;
    const heap = (): number => Math.round((Reflect.get(performance, 'memory') as { readonly usedJSHeapSize: number } | undefined)?.usedJSHeapSize ?? 0) / 1e6;
    const long: string[] = [];
    let phase = 'opening';
    const tasks = new PerformanceObserver((entries) => long.push(...entries.getEntries().map((entry) => `${phase}: ${Math.round(entry.duration)} ms`)));
    tasks.observe({ type: 'longtask', buffered: false });
    const before = heap();

    // All books on, the search opened: the kept indexes of the nineteen other books come into memory.
    shelf.setAllBooks(true);
    phase = 'indexes into memory';
    const began = performance.now();
    await typeSearch(opened.host, '', 0);
    for (let tries = 0; tries < 2000 && (shelf.getSnapshot().books.length < BOOKS || shelf.getSnapshot().loading > 0); tries++) await settle(10);
    const loaded = Math.round(performance.now() - began);
    await settle(300);
    const held = shelf.getSnapshot().books.reduce((sum, each) => sum + each.index.indexedPages.reduce((chars, indexed) => chars + (indexed ? indexed.folded.text.length + indexed.folded.folded.length : 0), 0), 0);
    const words = shelf.getSnapshot().books.reduce((sum, each) => sum + each.index.vocabulary.size, 0);
    const during = heap();

    const queries: Record<string, Answered> = {};
    for (const query of [WORDS.common, WORDS.title, 'thornwaek', 'brass star', WORDS.nowhere]) {
      phase = query;
      queries[query] = await answered(opened.host, query);
    }
    tasks.disconnect();

    // The search closed and its indexes let go: what it held is no longer held.
    await userEvent.keyboard('{Escape}');
    shelf.release();
    await settle(300);
    const report = { books: BOOKS, pages: BOOKS * 320, loadedMs: loaded, heldTextMb: Math.round(held / 1e5) / 10, words, heapMb: { before, during, after: heap() }, queries, longTasks: long, booksHeldAfter: shelf.getSnapshot().books.length };
    await commands.writeFile('plugins/statblock-importer/tests/ui/__screenshots__/find-all-fast.json', JSON.stringify(report, null, 1)).catch(() => undefined);

    expect(shelf.getSnapshot().books.length).toBe(0);
    // Every book but the one open answers, each with its name and its best five: a hundred and fourteen rows over this book's own.
    for (const query of [WORDS.common, WORDS.title, 'thornwaek']) expect(queries[query]?.results, query).toBeGreaterThanOrEqual((BOOKS - 1) * 6);
    expect(queries[WORDS.nowhere]?.results).toBe(0);
    for (const query of [WORDS.common, WORDS.title, 'thornwaek', 'brass star']) expect(queries[query]?.first ?? Infinity, query).toBeLessThanOrEqual(FIRST_MS);
    expect(long).toEqual([]);
  }));
});
