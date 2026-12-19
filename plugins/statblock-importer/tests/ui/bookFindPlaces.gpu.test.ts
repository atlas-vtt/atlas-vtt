import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import '../../styles/importer.scss';
import { t } from '../../src/i18n';
import { inPageWorkers } from '../support/inPageWorkers';
import type { ScreenStage } from '../support/screenStage';
import { heldIndex, WORDS } from '../support/searchBook';
import { openScreenBook, openSearchBook, readySearchPdf, settle, typeSearch, unacted, type SearchPdf } from '../support/searchStage';
import type { ToolBook } from '../support/toolBook';

/**
 * The search where room is short and while things move, in the real panel in Chromium: a narrow bar stays one row
 * with the search open, the list stays inside what holds the book, the marks stay on the pages turned by hand, and a
 * row pointed at stays where it is while a book still being read puts pages before it.
 */

let book: ToolBook | null = null;
let screen: ScreenStage | null = null;
let pdf: SearchPdf | null = null;

beforeAll(async () => {
  await page.viewport(1280, 800);
  pdf = await readySearchPdf();
}, 120_000);

afterEach(async () => {
  await book?.unmount();
  book = null;
  await screen?.dispose();
  screen = null;
});

function one(root: ParentNode, selector: string): HTMLElement {
  const element = root.querySelector<HTMLElement>(selector);
  if (!element) throw new Error(`nothing at ${selector}`);
  return element;
}

/** How far each side of `inner` lies inside `outer`: negative where it passes it. */
function inside(inner: Element, outer: Element): number {
  const [a, b] = [inner.getBoundingClientRect(), outer.getBoundingClientRect()];
  return Math.min(a.left - b.left, a.top - b.top, b.right - a.right, b.bottom - a.bottom);
}

/** What the open search must hold in a narrow place: one row of bar with the page steps, and field and list inside `bounds`. */
function expectFits(host: HTMLElement, bounds: Element): void {
  const bar = one(host, '.asi-reader-bar');
  const field = one(bar, '.asi-book-find__field');
  const steps = one(bar, '.asi-book-bar__pages');
  expect(bar.getBoundingClientRect().height).toBeLessThan(60);
  expect(steps.getBoundingClientRect().width).toBeGreaterThan(100);
  expect(Math.abs(steps.getBoundingClientRect().top - field.getBoundingClientRect().top)).toBeLessThan(8);
  expect(field.getBoundingClientRect().width).toBeGreaterThan(220);
  const rect = (element: Element): string => JSON.stringify(element.getBoundingClientRect());
  expect(inside(field, bounds), `field ${rect(field)} in ${rect(bounds)}`).toBeGreaterThanOrEqual(4);
  const results = one(host, '.asi-book-find__results');
  expect(inside(results, bounds), `list ${rect(results)} in ${rect(bounds)}`).toBeGreaterThanOrEqual(4);
  // The count and the steps are in the field, in view.
  for (const part of ['.asi-book-find__count', `[aria-label="${t('book.find.next')}"]`, `[aria-label="${t('book.find.close')}"]`]) expect(inside(one(field, part), field)).toBeGreaterThanOrEqual(0);
}

describe('the search where room is short', () => {
  it.each([480, 534])('keeps a floating panel %i px wide to one row of bar, the list inside the panel', (width) => unacted(async () => {
    if (!pdf) throw new Error('no book');
    book = await openSearchBook(pdf, { mode: 'floating', width, height: 640, layout: 'single', page: 3 });
    await typeSearch(book.host, WORDS.title);
    expectFits(book.host, book.frame);
  }));

  it('keeps a narrow box of the DM screen to one row of bar, the list inside the box', () => unacted(async () => {
    if (!pdf) throw new Error('no book');
    const shown = await openScreenBook(pdf, 440, 520, 'dark');
    screen = shown.stage;
    await typeSearch(shown.host, WORDS.title);
    expectFits(shown.host, shown.host);
  }));
});

describe('the search while things move', () => {
  it('keeps its marks on the pages while they are turned by hand, and its place in the results', () => unacted(async () => {
    if (!pdf) throw new Error('no book');
    book = await openSearchBook(pdf, { mode: 'floating', width: 1100, height: 700, page: 3 });
    const { host } = book;
    await typeSearch(host, WORDS.title);
    await userEvent.keyboard('{ArrowDown}{ArrowDown}{Enter}');
    await settle(900);
    const marks = (): number[] => [host.querySelectorAll('.asi-reader-found').length, host.querySelectorAll('.asi-reader-found[data-current]').length];
    expect(marks()).toEqual([4, 1]);
    await userEvent.click(one(host, `[aria-label="${t('book.next')}"]`));
    await settle(900);
    expect([marks(), host.querySelector('.asi-book-find[data-open]') !== null, host.querySelector('.asi-book-find__results')]).toEqual([[0, 0], true, null]);
    await userEvent.click(one(host, `[aria-label="${t('book.previous')}"]`));
    await settle(900);
    expect([marks(), one(host, '.asi-book-find__count').textContent]).toEqual([[4, 1], '3 of 60']);
  }));

  it('keeps the row under the pointer where it is while a book still being read puts pages before it', () => unacted(async () => {
    if (!pdf) throw new Error('no book');
    // Held once the five pages the index reads first, spread over the book, are read: the pages between them come after.
    const held = heldIndex(inPageWorkers(), 5);
    book = await openSearchBook(pdf, { mode: 'floating', width: 1100, height: 700, page: 3 }, held.workers, false);
    const { host } = book;
    await settle(1500);
    // A word that stands in a handful of lines of every page.
    await typeSearch(host, 'returns', 900);
    const list = one(host, '.asi-book-find__list');
    const count = (): number => Number(/of ([\d,]+)/.exec(one(host, '.asi-book-find__count').textContent ?? '')?.[1]?.replace(',', ''));
    const before = count();
    // The first line of the second page found: every page between the first and it is still to come.
    const second = list.querySelectorAll<HTMLElement>('.asi-book-find__group')[1];
    const pointed = second ? one(list, `[data-index="${Number(second.dataset.index) + 1}"]`) : null;
    if (!second || !pointed) throw new Error('no second page');
    expect([list.scrollTop, second.textContent?.startsWith('Page 1') === false]).toEqual([0, true]);
    await userEvent.hover(pointed);
    await settle(200);
    const [key, top] = [pointed.dataset.key ?? '', pointed.getBoundingClientRect().top];
    held.release();
    for (let tries = 0; tries < 400 && book.job.searchIndex.getProgress().phase !== 'ready'; tries++) await settle(50);
    await settle(600);
    expect(count() - before).toBeGreaterThan(1000);
    const row = list.querySelector<HTMLElement>(`[data-key="${key}"]`);
    expect(row === null ? 'gone from view' : Math.abs(row.getBoundingClientRect().top - top) <= 1).toBe(true);
  }));
});
