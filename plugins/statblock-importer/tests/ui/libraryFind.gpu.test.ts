import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { commands, page } from 'vitest/browser';
import '../../styles/importer.scss';
import '../support/obsidianDom';
import { t } from '../../src/i18n';
import type { BookSession } from '../../src/book/BookSession';
import { WORDS } from '../support/searchBook';
import { atlasBox, channels, CONTENT_PADDING, PRINTED, rows, settled, stale } from '../support/libraryBox';
import { browserShelf, storedIndexOf, TITLES, type ShelfBookOf } from '../support/searchShelf';
import { openSearchBook, readySearchPdf, settle, unacted, type SearchPdf } from '../support/searchStage';
import type { Theme, ToolBook } from '../support/toolBook';

/**
 * The search of the books' text under Atlas's books on its Books tab, in Chromium, in a stand-in for Atlas's content
 * (`libraryBox`): typed on, it lists each book as a block, its cover, name and count over an index of its pages, the
 * match marked as the reader marks it on the page; what it found fades while the next query is looked up; a result
 * pressed opens its book at that page with the search's marks. Over twenty books of 320 pages it is timed, and so is
 * scrolling a list of thousands of results. What was measured is written beside the screenshots.
 */

const BOOKS = 20;
const PAGES = 320;
/** The first books' answers are on screen this soon after the last key. */
const FIRST_MS = 200;
/** A book's block over its results: its row, and the room over every one but the first. */
const BOOK_ROW = 64;
const BOOK_GAP = 16;
const HIT_ROW = 30;
const LIST_WIDTH = 880;

let pdf: SearchPdf | null = null;
let library: ShelfBookOf[] = [];
let book: ToolBook | null = null;
const cleanup: (() => void)[] = [];

beforeAll(async () => {
  await page.viewport(1280, 800);
  pdf = await readySearchPdf();
  const stored = await storedIndexOf(pdf);
  library = Array.from({ length: BOOKS }, (_, at) => ({ title: TITLES[at] ?? `Book ${at}`, sha256: at === 0 ? pdf?.sha256 ?? '' : `book-${at}`, pageCount: PAGES, stored }));
}, 240_000);

afterEach(async () => {
  for (const each of cleanup.splice(0).reverse()) each();
  await book?.unmount();
  book = null;
  document.body.replaceChildren();
});

const box = (books: readonly ShelfBookOf[], theme: Theme, titles = true): ReturnType<typeof atlasBox> => {
  const { shelf } = browserShelf(books, () => null);
  return atlasBox(shelf, { theme, books: books.map((each) => each.sha256), titles }, cleanup);
};
const boxOf = (element: Element | null | undefined): DOMRect => element?.getBoundingClientRect() ?? new DOMRect(NaN, NaN, NaN, NaN);

describe.each(['dark', 'light'] as const satisfies readonly Theme[])('the search of the books\' text as it is seen, %s', (theme) => {
  it('lists each book as a block, its cover, name and count over an index of its pages, the match marked as the reader marks it', () => unacted(async () => {
    const atlas = box(library.slice(0, 3), theme);
    await atlas.type(WORDS.title);
    await settled(atlas.host, 3);
    await page.screenshot({ path: `__screenshots__/library-find-${theme}.png` });

    expect(atlas.host.querySelector('.asi-library-find__head h3')?.textContent).toBe(t('library.find.inText'));
    // Each book: a cover of the Books grid's look, its name, and under the name how much it holds.
    const first = rows(atlas.host, 'book')[0];
    const [cover, title, matches] = ['.asi-library-find__cover', '.asi-library-find__title', '.asi-library-find__matches'].map((part) => first?.querySelector(part));
    expect(rows(atlas.host, 'book').map((row) => row.querySelector('.asi-library-find__title')?.textContent)).toEqual(library.slice(0, 3).map((each) => each.title).sort((a, b) => a.localeCompare(b)));
    expect([boxOf(cover).width, boxOf(cover).height]).toEqual([40, 56]);
    expect(cover && getComputedStyle(cover).borderRadius).toBe('4px');
    expect(cover && getComputedStyle(cover).boxShadow).not.toBe('none');
    expect(matches?.textContent).toMatch(/^\d+ matches$/u);
    expect(Math.abs(boxOf(matches).left - boxOf(title).left)).toBeLessThan(1);
    expect(boxOf(matches).top).toBeGreaterThanOrEqual(boxOf(title).bottom - 1);
    // The cover stands on the content's edge, as Atlas's section header does.
    expect(Math.abs(boxOf(cover).left - boxOf(atlas.host).left)).toBeLessThan(1);

    // Every result's page leads it in one column, where the book's name begins, its figures of one width.
    const pages = rows(atlas.host).filter((row) => row.dataset.kind === 'page' || row.dataset.kind === 'section').map((row) => row.querySelector<HTMLElement>('.asi-library-find__page'));
    expect(pages.length).toBeGreaterThan(3);
    expect(new Set(pages.map((each) => Math.round(boxOf(each).left))).size).toBe(1);
    expect(new Set(pages.map((each) => Math.round(boxOf(each).width))).size).toBe(1);
    expect(Math.abs(boxOf(pages[0]).left - boxOf(title).left)).toBeLessThan(1);
    expect(pages[0] && getComputedStyle(pages[0]).fontVariantNumeric).toBe('tabular-nums');
    expect(pages.every((each) => new RegExp(`^${t('book.find.page', { page: '\\d+' }).replace('.', '\\.')}$`, 'u').test(each?.textContent ?? ''))).toBe(true);
    // An index reads in one sweep of the eye: the list stops short of a wide window's far side.
    expect(boxOf(atlas.host.querySelector('.asi-library-find__list')).width).toBe(LIST_WIDTH);

    // The match: the reader's yellow for a match on the page, softened for the theme, behind the theme's own text.
    const hit = rows(atlas.host, 'page')[0];
    const mark = hit?.querySelector('mark');
    expect(mark?.textContent?.toLowerCase()).toBe(WORDS.title);
    const found = atlas.host.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'svg')).appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'rect'));
    found.classList.add('asi-reader-found');
    const [reader, marked] = [channels(getComputedStyle(found).fill), channels(mark ? getComputedStyle(mark).backgroundColor : '')];
    expect(marked.slice(0, 3).map((each, at) => Math.abs(each - (reader[at] ?? 0)))).toEqual([0, 0, 0].map(() => expect.closeTo(0, 2)));
    expect(marked[3]).toBe(theme === 'dark' ? 0.3 : 0.8);
    const normal = atlas.host.appendChild(document.createElement('span'));
    normal.style.color = 'var(--text-normal)';
    expect(mark && getComputedStyle(mark).color).toBe(getComputedStyle(normal).color);
    found.parentElement?.remove();
    normal.remove();

    // A result's surface stands in from the cover, never under it; one line each, of one height.
    expect(boxOf(hit).left).toBeGreaterThan(boxOf(cover).right);
    expect(new Set(rows(atlas.host, 'page').map((row) => boxOf(row).height))).toEqual(new Set([30]));
  }));

  it('stands as a section of Atlas\'s, as far down the content as Atlas\'s first section where no book\'s name holds the search', () => unacted(async () => {
    const atlas = box(library.slice(0, 2), theme, false);
    await atlas.type(WORDS.title);
    await settled(atlas.host, 2);
    await page.screenshot({ path: `__screenshots__/library-find-alone-${theme}.png` });
    const head = atlas.host.querySelector('.asi-library-find__head');
    // No room of the search's own over its header: what stands over it is Atlas's.
    expect(boxOf(head).top - boxOf(atlas.location).bottom).toBeLessThanOrEqual(CONTENT_PADDING + 0.5);
    // The header as Atlas draws its own (`.atlas-section-header`): 24 px, a 12 px chevron, its name and count 12 px.
    expect(boxOf(head).height).toBe(24);
    expect(boxOf(head?.querySelector('svg')).width).toBe(12);
    expect(head && getComputedStyle(head).columnGap).toBe('4px');
    for (const part of ['h3', '.asi-library-find__count']) expect(getComputedStyle(head?.querySelector(part) ?? head ?? document.body).fontSize).toBe('12px');
  }));
});

describe('the search of the books\' text as it is used', () => {
  it('fades what it found while the next query is looked up, in place, then shows that query\'s', () => unacted(async () => {
    const atlas = box(library.slice(0, 3), 'dark');
    await atlas.type(WORDS.common);
    await settled(atlas.host, 3);
    const first = rows(atlas.host, 'page')[0];
    atlas.search(WORDS.title);
    await settle(16);
    expect(stale(atlas.host)).toBe(true);
    expect(getComputedStyle(rows(atlas.host, 'page')[0] ?? atlas.host).opacity).toBe('0.6');
    expect(getComputedStyle(rows(atlas.host, 'book')[0] ?? atlas.host).opacity).toBe('1');
    await page.screenshot({ path: '__screenshots__/library-find-stale.png' });
    await settled(atlas.host, 3);
    expect(stale(atlas.host)).toBe(false);
    expect(rows(atlas.host, 'page')[0]?.querySelector('mark')?.textContent?.toLowerCase()).toBe(WORDS.title);
    expect(first?.isConnected).toBe(false);
  }));

  it('opens its book at the page of a result pressed, the search\'s query in the book\'s field, with Atlas\'s asset manager closed first', () => unacted(async () => {
    if (!pdf) throw new Error('no book');
    let session: BookSession | null = null;
    const { shelf } = browserShelf(library.slice(0, 3), () => session);
    const opened = await openSearchBook(pdf, { mode: 'floating', width: 1100, height: 700, page: 0, shelf: () => shelf });
    book = opened;
    session = opened.job;
    const atlas = atlasBox(shelf, { theme: 'dark', books: library.slice(0, 3).map((each) => each.sha256) }, cleanup);
    await atlas.type(WORDS.rare);
    await settled(atlas.host, 1);
    const ours = rows(atlas.host).findIndex((row) => row.dataset.kind === 'book' && row.textContent?.includes(TITLES[0]));
    const hit = rows(atlas.host).slice(ours + 1).find((row) => row.dataset.kind === 'page');
    const printed = Number(/(\d+)/.exec(hit?.querySelector('.asi-library-find__page')?.textContent ?? '')?.[1]);
    hit?.click();
    await settle(600);
    expect(atlas.closed).toHaveBeenCalledTimes(1);
    const pageNow = opened.job.reader.store.getState().page;
    // The page printed `printed` is the file's page `printed - PRINTED`, counted from one; a spread shows it beside another.
    expect(Math.abs(pageNow - (printed - PRINTED - 1))).toBeLessThanOrEqual(1);
    expect(opened.host.querySelector<HTMLInputElement>('.asi-book-find input')?.value).toBe(WORDS.rare);
  }));
});

describe('the search of the books\' text over twenty books of 320 pages', () => {
  it('answers within 200 ms of the last key, blocks the page for no long task, and scrolls thousands of results mounting only those in view', () => unacted(async () => {
    const { shelf } = browserShelf(library, () => null);
    const atlas = atlasBox(shelf, { theme: 'dark', books: library.map((each) => each.sha256) }, cleanup);
    const long: string[] = [];
    let phase = 'indexes into memory';
    const tasks = new PerformanceObserver((entries) => long.push(...entries.getEntries().map((entry) => `${phase}: ${Math.round(entry.duration)} ms`)));
    tasks.observe({ type: 'longtask', buffered: false });
    atlas.search('w');
    for (let tries = 0; tries < 2000 && (shelf.getSnapshot().books.length < BOOKS || shelf.getSnapshot().loading > 0); tries++) await settle(10);
    await settle(300);

    const answers: Record<string, { first: number | null; all: number | null; height: number }> = {};
    for (const query of [WORDS.common, WORDS.title, 'brass star', WORDS.nowhere]) {
      phase = query;
      atlas.search('');
      await settle(50);
      let [first, last, lastKey, count] = [0, 0, 0, ''];
      const seen = new MutationObserver(() => {
        const now = performance.now();
        if (first === 0 && rows(atlas.host, 'book').length > 0 && !stale(atlas.host)) first = now;
        const counted = atlas.host.querySelector('.asi-library-find__count')?.textContent ?? '';
        if (counted !== count) [count, last] = [counted, now];
      });
      seen.observe(atlas.host, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['data-stale'] });
      for (let typed = 1; typed <= query.length; typed++) {
        atlas.search(query.slice(0, typed));
        lastKey = performance.now();
        await settle(70);
      }
      await settle(1200);
      seen.disconnect();
      // Only the rows in view are mounted: the list's height says how many there are.
      const height = atlas.host.querySelector('.asi-library-find__list')?.getBoundingClientRect().height ?? 0;
      answers[query] = { first: first === 0 ? null : Math.round(first - lastKey), all: last === 0 ? null : Math.round(last - lastKey), height: Math.round(height) };
    }

    // Every book's every result of the commonest word, then the list scrolled through, a stretch each frame.
    phase = 'show all';
    atlas.search(WORDS.common);
    await settled(atlas.host, 1);
    const closed = (): HTMLElement | undefined => rows(atlas.host, 'more').find((row) => row.querySelector('.asi-library-find__more[data-open]') === null);
    for (let more = closed(); more; more = closed()) {
      more.click();
      await settle(60);
    }
    await settle(800);
    const listHeight = atlas.host.querySelector<HTMLElement>('.asi-library-find__list')?.getBoundingClientRect().height ?? 0;
    const matches = Number(atlas.host.querySelector('.asi-library-find__count')?.textContent ?? 0);
    // Through the whole list in the frames there are.
    const step = Math.max(HIT_ROW * 2, listHeight / 200);
    phase = 'scroll';
    const frames: number[] = [];
    let mounted = 0;
    let before = performance.now();
    for (let frame = 0; frame < 240; frame++) {
      atlas.scroller.scrollTop += step;
      await new Promise((done) => requestAnimationFrame(done));
      const now = performance.now();
      frames.push(now - before);
      before = now;
      mounted = Math.max(mounted, rows(atlas.host).length);
    }
    tasks.disconnect();
    const sorted = [...frames].sort((a, b) => a - b);
    const report = {
      books: BOOKS, pages: BOOKS * PAGES, matches, answers, longTasks: long,
      scroll: { listHeightPx: Math.round(listHeight), rows: Math.round((listHeight - BOOKS * BOOK_ROW - (BOOKS - 1) * BOOK_GAP) / HIT_ROW), frames: frames.length, medianMs: Math.round((sorted[frames.length >> 1] ?? 0) * 10) / 10, p95Ms: Math.round((sorted[Math.floor(frames.length * 0.95)] ?? 0) * 10) / 10, maxMs: Math.round((sorted.at(-1) ?? 0) * 10) / 10, mostRowsMounted: mounted },
    };
    await commands.writeFile('plugins/statblock-importer/tests/ui/__screenshots__/library-find-fast.json', JSON.stringify(report, null, 1)).catch(() => undefined);

    for (const query of [WORDS.common, WORDS.title]) {
      // Every book with its name and its best few, a row each of 30 px: a book's row 64 px and the room over it 16.
      const results = ((answers[query]?.height ?? 0) - BOOKS * BOOK_ROW - (BOOKS - 1) * BOOK_GAP) / HIT_ROW;
      expect(Number.isInteger(results) && results >= BOOKS && results <= BOOKS * 6, `${query}: ${results}`).toBe(true);
    }
    for (const query of [WORDS.common, WORDS.title, 'brass star']) expect(answers[query]?.first ?? Infinity, query).toBeLessThanOrEqual(FIRST_MS);
    expect(answers['brass star']?.height).toBeGreaterThan(BOOKS * BOOK_ROW);
    expect(answers[WORDS.nowhere]?.height).toBe(0);
    // Thousands of results, a row a page: a list many times as tall as the box it scrolls in.
    expect(matches).toBeGreaterThan(5000);
    expect(listHeight).toBeGreaterThan(atlas.scroller.clientHeight * 15);
    expect(mounted).toBeLessThan(80);
    expect(long).toEqual([]);
  }));
});
