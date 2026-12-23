import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import '../../styles/importer.scss';
import { t } from '../../src/i18n';
import type { OutlineEntry } from '../../src/source/pdfTypes';
import { loadMupdf, provideWasmModule } from '../../src/source/mupdfLoader';
import { compiledMupdf } from '../support/mupdfWasm';
import { reduceMotion, settle, unacted } from '../support/searchStage';
import { openToolBook, type ToolBook } from '../support/toolBook';

/**
 * The contents' chapters open and close in the real panel in Chromium: by the chevron before a chapter's name, which
 * turns a quarter as it does, the chapter being read open of itself, every match of a search shown, the entries under
 * an open chapter hung from a hairline in its indent, and the rows above a chapter opened or closed left where they are.
 * The book has twelve chapters of three sections each, chapter by chapter on its twelve pages.
 */

const OUTLINE: readonly OutlineEntry[] = Array.from({ length: 12 }, (_, at) => ({
  title: `Chapter ${at + 1}`,
  page: at,
  top: null,
  children: Array.from({ length: 3 }, (__, section) => ({ title: `Section ${at + 1}.${section + 1}`, page: at, top: 100 + section * 200, children: [] })),
}));

let book: ToolBook | null = null;

beforeAll(async () => {
  await page.viewport(1280, 800);
  document.body.style.cssText = 'margin: 0; background: rgb(47 93 58)';
  const compiled = await compiledMupdf();
  provideWasmModule(() => Promise.resolve(compiled));
  await Promise.all([import('mupdf'), loadMupdf()]);
}, 120_000);

afterEach(async () => {
  await reduceMotion(false);
  await book?.unmount();
  book = null;
});

async function opened(at: number, height = 700): Promise<ToolBook> {
  book = await openToolBook({ mode: 'floating', width: 1100, height, layout: 'single', page: at, theme: 'dark', outline: OUTLINE });
  await settle(400);
  return book;
}

function one<T extends Element = HTMLElement>(root: ParentNode, selector: string): T {
  const element = root.querySelector<T>(selector);
  if (!element) throw new Error(`nothing at ${selector}`);
  return element;
}

const titleOf = (row: Element): string => row.querySelector('.asi-reader-side__text')?.textContent ?? '';
const rows = (host: HTMLElement): HTMLElement[] => [...host.querySelectorAll<HTMLElement>('.asi-reader-side__row')];
const titles = (host: HTMLElement): string[] => rows(host).map(titleOf);
const rowOf = (host: HTMLElement, title: string): HTMLElement => {
  const row = rows(host).find((each) => titleOf(each) === title);
  if (!row) throw new Error(`no entry ${title}`);
  return row;
};
const chevronOf = (host: HTMLElement, title: string): HTMLElement => one(rowOf(host, title).parentElement ?? host, ':scope > .asi-reader-side__fold');
/** The sections shown, by chapter: `3` for "Section 3.1" to "Section 3.3". */
const openChapters = (host: HTMLElement): number[] => [...new Set(titles(host).filter((title) => title.startsWith('Section')).map((title) => Number(/Section (\d+)\./u.exec(title)?.[1])))];
const topOf = (element: Element): number => Math.round(element.getBoundingClientRect().top * 2) / 2;

async function toPage(host: HTMLElement, number: number): Promise<void> {
  await userEvent.click(one(host, 'button.asi-book-bar__where'));
  await userEvent.keyboard(`${number}{Enter}`);
  await settle(900);
}

describe('the contents\' chapters', () => {
  it('open and close by the chevron before the name, which turns a quarter to point down, and the name still turns the pages', () => unacted(async () => {
    const { host } = await opened(0);
    const pageNow = (): string => one(host, 'button.asi-book-bar__where').textContent ?? '';
    const start = pageNow();
    const before = [titles(host).length, openChapters(host)];
    const chevron = chevronOf(host, 'Chapter 4');
    expect([chevron.getAttribute('aria-expanded'), chevron.getAttribute('aria-label')]).toEqual(['false', t('reader.contents.open', { title: 'Chapter 4' })]);
    await userEvent.click(chevron);
    await settle(400);
    const open = [titles(host).slice(titles(host).indexOf('Chapter 4'), titles(host).indexOf('Chapter 4') + 5), openChapters(host), getComputedStyle(one<SVGElement>(chevron, 'svg')).rotate, chevron.getAttribute('aria-expanded'), pageNow() === start];
    await userEvent.click(chevronOf(host, 'Chapter 4'));
    await settle(400);
    const shut = [titles(host).length, openChapters(host), getComputedStyle(one<SVGElement>(chevronOf(host, 'Chapter 4'), 'svg')).rotate, pageNow() === start];
    await userEvent.click(rowOf(host, 'Chapter 6'));
    await settle(600);
    expect([before, open, shut, pageNow() === start]).toEqual([
      [15, [1]],
      [['Chapter 4', 'Section 4.1', 'Section 4.2', 'Section 4.3', 'Chapter 5'], [1, 4], '90deg', 'true', true],
      [15, [1], 'none', true],
      false,
    ]);
  }));

  it('turn the chevron in a short motion, and at once where reduced motion is asked for', () => unacted(async () => {
    const { host } = await opened(0);
    const glyph = (): SVGElement => one<SVGElement>(chevronOf(host, 'Chapter 3'), 'svg');
    const moving = getComputedStyle(glyph());
    expect([moving.transitionProperty, parseFloat(moving.transitionDuration) > 0, parseFloat(moving.transitionDuration) <= 0.25]).toEqual(['rotate', true, true]);
    await reduceMotion(true);
    await settle(100);
    expect(parseFloat(getComputedStyle(glyph()).transitionDuration)).toBe(0);
  }));

  it('open the chapter being read of itself, and the next one as the pages turn into it, keeping one opened by hand', () => unacted(async () => {
    const { host } = await opened(5);
    const first = openChapters(host);
    await userEvent.click(chevronOf(host, 'Chapter 2'));
    await settle(300);
    await toPage(host, 9);
    expect([first, openChapters(host), rowOf(host, 'Chapter 9').getAttribute('aria-current')]).toEqual([[6], [2, 9], 'true']);
  }));

  it('show, searched, the matches in closed chapters under their chapter, and the folds again once the search is cleared', () => unacted(async () => {
    const { host } = await opened(0);
    await userEvent.click(one(host, '.asi-reader-side__search-field'));
    await userEvent.keyboard('section 7.2');
    await settle(300);
    const found = [titles(host), host.querySelectorAll('.asi-reader-side__fold').length];
    await userEvent.keyboard('{Control>}a{/Control}{Backspace}');
    await settle(300);
    expect([...found, openChapters(host)]).toEqual([['Chapter 7', 'Section 7.2'], 0, [1]]);
  }));

  it('hang the sections of an open chapter from a hairline under its chevron, in the indent, unbroken from row to row', () => unacted(async () => {
    const { host } = await opened(0);
    const chevron = chevronOf(host, 'Chapter 1').getBoundingClientRect();
    const guides = ['Section 1.1', 'Section 1.2', 'Section 1.3'].map((title) => one(rowOf(host, title).parentElement ?? host, ':scope > .asi-reader-side__guide'));
    const boxes = guides.map((each) => each.getBoundingClientRect());
    const text = one(rowOf(host, 'Section 1.1'), '.asi-reader-side__text').getBoundingClientRect();
    const middle = (chevron.left + chevron.right) / 2;
    const style = getComputedStyle(guides[0] ?? host);
    expect(boxes.map((each) => Math.abs((each.left + each.right) / 2 - middle) <= 1)).toEqual([true, true, true]);
    expect([boxes[0]?.width, boxes.every((each) => each.right < text.left - 4), style.backgroundColor !== 'rgba(0, 0, 0, 0)']).toEqual([1, true, true]);
    // From just under the chapter's row on through every gap between the sections' rows.
    const chapterRow = rowOf(host, 'Chapter 1').getBoundingClientRect();
    expect([Math.round(boxes[0]?.top ?? 0) <= Math.round(chapterRow.bottom), boxes.slice(1).map((each, at) => Math.round(each.top - (boxes[at]?.bottom ?? 0)))]).toEqual([true, [0, 0]]);
    // A chapter's row has none.
    expect(rowOf(host, 'Chapter 2').parentElement?.querySelector('.asi-reader-side__guide')).toBeNull();
  }));

  it('leave the rows above a chapter opened or closed where they are, by the chevron and by the keys, the chapter being read out of view', () => unacted(async () => {
    // A panel low enough that the list scrolls, the chapter being read the last.
    const { host } = await opened(11, 520);
    const list = one(host, '.asi-reader-side__body');
    list.scrollTop = 0;
    await userEvent.hover(one(host, '.asi-reader-page'));
    await settle(1000);
    const above = (): number[] => ['Chapter 1', 'Chapter 2', 'Chapter 3'].map((title) => topOf(rowOf(host, title)));
    const before = [list.scrollTop, above()];
    // The keys on Chapter 3's row, the pointer on the page: the current entry moves down, and the list stays.
    rowOf(host, 'Chapter 3').focus();
    await userEvent.keyboard('{ArrowRight}');
    await settle(900);
    const opened3 = [list.scrollTop, above(), openChapters(host)];
    await userEvent.keyboard('{ArrowLeft}');
    await settle(900);
    const closed3 = [list.scrollTop, above(), openChapters(host)];
    // Scrolled a little, Chapter 4 opened by its chevron: what stands above it stays.
    list.scrollTop = 40;
    await settle(200);
    const scrolled = [list.scrollTop, above()];
    await userEvent.click(chevronOf(host, 'Chapter 4'));
    await settle(600);
    expect([opened3, closed3]).toEqual([[...before, [3, 12]], [...before, [12]]]);
    expect([list.scrollTop, above(), openChapters(host)]).toEqual([...scrolled, [4, 12]]);
    expect(list.scrollHeight).toBeGreaterThan(list.clientHeight + 100);
  }));
});
