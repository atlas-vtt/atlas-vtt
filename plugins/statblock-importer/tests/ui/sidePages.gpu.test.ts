import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import '../../styles/importer.scss';
import type { PdfWorkers } from '../../src/book/pdfDocument';
import { t } from '../../src/i18n';
import { SIDE_WIDTH } from '../../src/ui/read/sideWidth';
import type { CallOptions } from '../../src/worker/PdfWorkerClient';
import type { WorkerRequest } from '../../src/worker/protocol';
import type { Lane } from '../../src/worker/taskQueue';
import { inPageWorkers } from '../support/inPageWorkers';
import { openSearchBook, readySearchPdf, settle, unacted, type SearchPdf } from '../support/searchStage';
import { WORDS } from '../support/searchBook';
import type { ToolBook } from '../support/toolBook';

/**
 * The side panel's pages in the real panel in Chromium, over the plugin's own PDF worker: the thumbnails drawn with
 * their numbers, the pages in view marked, a press turning to a page, and only the rows near view drawn, small and in
 * the preload lane. A book of four hundred pages is scrolled through from end to end, its frames timed.
 */

/** A whole page the worker was asked to draw. */
interface Drawn {
  readonly page: number;
  readonly scale: number;
  readonly lane: Lane | undefined;
}

let book: ToolBook | null = null;
let short: SearchPdf | null = null;
let long: SearchPdf | null = null;

beforeAll(async () => {
  await page.viewport(1280, 800);
  document.body.style.cssText = 'margin: 0; background: rgb(47 93 58)';
  short = await readySearchPdf({ pages: 40 });
  long = await readySearchPdf({ pages: 400 });
}, 240_000);

afterEach(async () => {
  await book?.unmount();
  book = null;
});

/** The plugin's workers, telling each whole page they are asked to draw. */
function counted(drawn: Drawn[]): PdfWorkers {
  const inner = inPageWorkers();
  return {
    create: () => {
      const client = inner.create();
      const call = client.call.bind(client);
      client.call = ((request: WorkerRequest, options?: CallOptions) => {
        if (request.method === 'render' && request.rect === null) drawn.push({ page: request.page, scale: request.scale, lane: options?.lane });
        return call(request, options);
      }) as typeof client.call;
      return client;
    },
    release: (client) => inner.release(client),
  };
}

function one(root: ParentNode, selector: string): HTMLElement {
  const element = root.querySelector<HTMLElement>(selector);
  if (!element) throw new Error(`nothing at ${selector}`);
  return element;
}

const numberOf = (thumb: Element): string => thumb.querySelector('.asi-reader-side__thumb-number')?.textContent ?? '';
const thumbs = (host: HTMLElement): HTMLElement[] => [...host.querySelectorAll<HTMLElement>('.asi-reader-side__thumb')];
const marked = (host: HTMLElement): string[] => thumbs(host).filter((thumb) => thumb.getAttribute('aria-current') === 'true').map(numberOf);

async function openContentsMenu(host: HTMLElement): Promise<HTMLElement[]> {
  await userEvent.click(one(host, '.asi-reader-side__filter'));
  for (let tries = 0; tries < 40 && !document.querySelector('[role="menu"]'); tries++) await settle(25);
  return [...document.querySelectorAll<HTMLElement>('[role="menu"] [role="menuitemcheckbox"]')];
}

async function openPages(host: HTMLElement): Promise<void> {
  const items = await openContentsMenu(host);
  const pick = items.find((item) => (item.querySelector('.asi-ctx-item__label')?.textContent ?? item.textContent) === t('reader.contents.pages'));
  if (!pick) throw new Error('no page thumbnails item in contents filter');
  await userEvent.click(pick);
  for (let tries = 0; tries < 100 && host.querySelectorAll('.asi-reader-side__thumb-page[data-drawn]').length < 2; tries++) await settle(50);
  await settle(300);
}

async function dragResize(host: HTMLElement, dx: number, steps = 8): Promise<void> {
  const handle = one(host, '.asi-reader-side__resize');
  const box = handle.getBoundingClientRect();
  const startX = Math.round(box.left + box.width / 2);
  const y = Math.round(box.top + box.height / 2);
  handle.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, pointerId: 1, clientX: startX, clientY: y }));
  for (let step = 1; step <= steps; step++) {
    const x = Math.round(startX + (dx * step) / steps);
    handle.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, cancelable: true, button: 0, pointerId: 1, clientX: x, clientY: y }));
    await new Promise((done) => requestAnimationFrame(done));
  }
  handle.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, button: 0, pointerId: 1, clientX: startX + dx, clientY: y }));
  await settle(350);
}

describe('the side panel\'s pages', () => {
  it('draws the pages near view with their numbers, marks the spread in view, and a press turns to its page', () => unacted(async () => {
    if (!short) throw new Error('no book');
    const drawn: Drawn[] = [];
    book = await openSearchBook(short, { mode: 'floating', width: 1100, height: 700, theme: 'dark', page: 20 }, counted(drawn), false);
    const { host } = book;
    // Exactly three tabs (Contents, Bookmarks, Highlights), each keeping to one line in the side panel's width.
    const tabs = [...host.querySelectorAll<HTMLElement>('.asi-reader-side__tabs button')];
    expect(tabs.map((button) => button.textContent)).toEqual([t('reader.side.contents'), t('reader.side.bookmarks'), t('reader.side.highlights')]);
    for (const option of tabs) expect(option.scrollWidth).toBeLessThanOrEqual(option.clientWidth);
    const before = drawn.length;
    await openPages(host);
    await page.screenshot({ path: '__screenshots__/side-pages-dark.png' });
    const list = one(host, '.asi-reader-side__body').getBoundingClientRect();
    const seen = thumbs(host).filter((thumb) => {
      const box = thumb.getBoundingClientRect();
      return box.bottom > list.top && box.top < list.bottom;
    });
    // Every thumbnail in view is drawn and numbered as the reader numbers its page; the pages in view are marked, the list on them.
    expect(seen.length).toBeGreaterThanOrEqual(2);
    for (const thumb of seen) {
      expect(thumb.querySelector('.asi-reader-side__thumb-page[data-drawn] canvas[data-drawn]')).not.toBeNull();
      expect(thumb.getAttribute('aria-label')).toBe(t('book.pageLabel', { page: numberOf(thumb) }));
    }
    const at = marked(host);
    expect(at).toHaveLength(2);
    expect(at).toContain('21');
    expect(seen.map(numberOf)).toContain(at[0]);
    // A thumbnail fills the list's width less the plate's inset, its canvas as many pixels as it shows at the screen's density, no more than twice.
    const canvas = seen[0]?.querySelector('canvas');
    if (!canvas) throw new Error('no canvas');
    const shown = canvas.getBoundingClientRect();
    expect(shown.width).toBeGreaterThan(list.width - 30);
    expect(canvas.width / shown.width).toBeGreaterThanOrEqual(Math.min(2, devicePixelRatio) * 0.99);
    expect(canvas.width / shown.width).toBeLessThanOrEqual(2 * 1.2);
    // Only the rows near view were drawn, each once, small, after the pages' own renders.
    const thumbsDrawn = drawn.slice(before).filter((each) => each.lane === 'preload' && each.scale < 1);
    const pages = thumbsDrawn.map((each) => each.page);
    expect(new Set(pages).size).toBe(pages.length);
    expect(pages.length).toBeGreaterThanOrEqual(seen.length);
    expect(pages.length).toBeLessThanOrEqual(seen.length + 4);
    for (const each of pages) expect(Math.abs(each - 20)).toBeLessThanOrEqual(5);
    // A press on a page before the spread turns to it.
    const next = seen.find((thumb) => thumb.getAttribute('aria-current') !== 'true');
    if (!next) throw new Error('no page beside the spread in view');
    await userEvent.click(next);
    await settle(900);
    expect(marked(host)).toContain(numberOf(next));
    expect(one(host, '.asi-book-bar__where').textContent).toContain(numberOf(next));
  }));

  it('scrolls a book of four hundred pages from end to end in smooth frames, drawing only where it comes to rest', () => unacted(async () => {
    if (!long) throw new Error('no book');
    const drawn: Drawn[] = [];
    book = await openSearchBook(long, { mode: 'floating', width: 1100, height: 700, theme: 'light', page: 0 }, counted(drawn), false);
    const { host } = book;
    await openPages(host);
    const before = drawn.length;
    const list = one(host, '.asi-reader-side__body');
    const end = list.scrollHeight - list.clientHeight;
    const frames: number[] = [];
    let last = performance.now();
    // Two seconds from the top to the end, a frame's scroll at a time, as a fast fling or a dragged scrollbar moves it.
    const steps = 120;
    for (let step = 1; step <= steps; step++) {
      list.scrollTop = (end * step) / steps;
      await new Promise((done) => requestAnimationFrame(done));
      const now = performance.now();
      frames.push(now - last);
      last = now;
    }
    const passing = drawn.length - before;
    await settle(800);
    const sorted = [...frames].sort((a, b) => a - b);
    const p95 = sorted[Math.floor(sorted.length * 0.95)] ?? 0;
    const worst = sorted[sorted.length - 1] ?? 0;
    const mean = frames.reduce((sum, frame) => sum + frame, 0) / frames.length;
    console.info(`side pages scroll, 400 pages over ${Math.round(end)} px: mean ${mean.toFixed(1)} ms, p95 ${p95.toFixed(1)} ms, worst ${worst.toFixed(1)} ms a frame; ${passing} pages drawn while passing, ${drawn.length - before - passing} at rest`);
    expect(p95).toBeLessThan(34);
    // A fling asks the worker for no page it only passes; where it rests, the rows there are drawn.
    expect(passing).toBeLessThanOrEqual(6);
    const rest = thumbs(host).map((thumb) => Number(numberOf(thumb)));
    expect(Math.max(...rest)).toBe(400);
    expect(host.querySelectorAll('.asi-reader-side__thumb-page[data-drawn]').length).toBeGreaterThanOrEqual(2);
    await page.screenshot({ path: '__screenshots__/side-pages-light-end.png' });
  }), 60_000);

  it('resizes the left sidebar smoothly across Contents thumbnails, outline, Bookmarks and Highlights without moving the floating panel or overlapping thumbnails, and resets on double-click', () => unacted(async () => {
    if (!short) throw new Error('no book');
    book = await openSearchBook(short, { mode: 'floating', width: 1120, height: 720, theme: 'dark', page: 4 }, undefined, false);
    const { frame, host } = book;
    const frameBefore = frame.getBoundingClientRect();
    await openPages(host);
    const sideBefore = one(host, '.asi-reader-side').getBoundingClientRect().width;
    expect(Math.round(sideBefore)).toBe(SIDE_WIDTH.default);

    // Widen the sidebar by +156px (~420px): panel stays put, docked header stays aligned, thumbnails grow crisply without overlap.
    await dragResize(host, 156);
    const sideWide = one(host, '.asi-reader-side').getBoundingClientRect();
    const frameAfter = frame.getBoundingClientRect();
    expect(Math.abs(frameAfter.left - frameBefore.left)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(frameAfter.top - frameBefore.top)).toBeLessThanOrEqual(0.5);
    expect(Math.round(sideWide.width)).toBe(420);
    // Docked header tools and reader bar keep their exact 12px inset from the widened sidebar.
    expect(Math.round(one(host, '.asi-book-header__start .btn').getBoundingClientRect().left - sideWide.right)).toBe(12);
    expect(Math.round(one(host, '.asi-reader-bar .btn').getBoundingClientRect().left - sideWide.right)).toBe(12);

    // Visible thumbnails fill the widened width, never overlap, and re-render crisp for the wider box.
    const list = one(host, '.asi-reader-side__body').getBoundingClientRect();
    const items = [...host.querySelectorAll<HTMLElement>('.asi-reader-side__thumb-item')]
      .map((el) => ({ el, box: el.getBoundingClientRect() }))
      .filter(({ box }) => box.bottom > list.top && box.top < list.bottom)
      .sort((a, b) => a.box.top - b.box.top);
    expect(items.length).toBeGreaterThanOrEqual(2);
    for (let i = 1; i < items.length; i++) {
      expect(items[i]!.box.top).toBeGreaterThanOrEqual(items[i - 1]!.box.bottom - 0.5);
    }
    const canvas = items[0]?.el.querySelector('canvas');
    if (!canvas) throw new Error('no resized thumbnail canvas');
    const shown = canvas.getBoundingClientRect();
    expect(shown.width).toBeGreaterThan(list.width - 30);
    expect(canvas.width / shown.width).toBeGreaterThanOrEqual(Math.min(2, devicePixelRatio) * 0.99);
    await page.screenshot({ path: '__screenshots__/side-pages-resized.png' });

    // Width stays applied across Bookmarks, Highlights, and back to Contents outline.
    for (const label of [t('reader.side.bookmarks'), t('reader.side.highlights'), t('reader.side.contents')]) {
      const tab = [...host.querySelectorAll<HTMLElement>('.asi-reader-side__tabs button')].find((b) => b.textContent === label);
      if (!tab) throw new Error(`no ${label}`);
      await userEvent.click(tab);
      await settle(100);
      expect(Math.round(one(host, '.asi-reader-side').getBoundingClientRect().width)).toBe(420);
    }
    const menuItems = await openContentsMenu(host);
    const allItem = menuItems.find((item) => (item.querySelector('.asi-ctx-item__label')?.textContent ?? item.textContent) === t('reader.contents.all'));
    if (!allItem) throw new Error('no all item in contents filter');
    await userEvent.click(allItem);
    await settle(150);
    expect(host.querySelector('.asi-reader-side__thumbs')).toBeNull();
    expect(Math.round(one(host, '.asi-reader-side').getBoundingClientRect().width)).toBe(420);

    // Narrow to minimum width: all 3 tabs still stay on one line with zero clipping.
    await dragResize(host, -300);
    expect(Math.round(one(host, '.asi-reader-side').getBoundingClientRect().width)).toBe(SIDE_WIDTH.min);
    for (const option of host.querySelectorAll<HTMLElement>('.asi-reader-side__tabs button')) {
      expect(option.scrollWidth).toBeLessThanOrEqual(option.clientWidth);
    }

    // Double-click resets to the default width.
    one(host, '.asi-reader-side__resize').dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, button: 0 }));
    await settle(150);
    expect(Math.round(one(host, '.asi-reader-side').getBoundingClientRect().width)).toBe(SIDE_WIDTH.default);
  }));

  it('prefetches in scroll direction and hits warm cache with zero blank flash on scroll-back without blocking main page renders', () => unacted(async () => {
    if (!short) throw new Error('no book');
    const drawn: Drawn[] = [];
    book = await openSearchBook(short, { mode: 'floating', width: 1100, height: 700, theme: 'light', page: 0 }, counted(drawn), false);
    const { host } = book;
    await openPages(host);
    const list = one(host, '.asi-reader-side__body');
    const visibleDrawn = (): number => {
      const box = list.getBoundingClientRect();
      return thumbs(host).filter((thumb) => {
        const rect = thumb.getBoundingClientRect();
        return rect.bottom > box.top && rect.top < box.bottom && thumb.querySelector('.asi-reader-side__thumb-page[data-drawn]') !== null;
      }).length;
    };
    const visibleCount = (): number => {
      const box = list.getBoundingClientRect();
      return thumbs(host).filter((thumb) => {
        const rect = thumb.getBoundingClientRect();
        return rect.bottom > box.top && rect.top < box.bottom;
      }).length;
    };
    // Slow browsing scroll downward triggers scroll-direction prefetch ahead of the viewport.
    for (let step = 1; step <= 6; step++) {
      list.scrollTop = step * 180;
      await settle(160);
    }
    await settle(500);
    const drawnAfterDown = drawn.length;
    const maxDrawnPage = Math.max(...drawn.filter((d) => d.lane === 'preload' && d.scale < 1).map((d) => d.page));
    const maxVisiblePage = Math.max(...thumbs(host).map((thumb) => Number(numberOf(thumb)) - 1));
    expect(maxDrawnPage).toBeGreaterThan(maxVisiblePage);

    // Navigating to an uncached far page renders the main page promptly in the render lane without being blocked.
    const farThumb = thumbs(host).find((thumb) => Number(numberOf(thumb)) >= 5);
    if (!farThumb) throw new Error('no far thumbnail');
    const farPage = Number(numberOf(farThumb)) - 1;
    const t0 = performance.now();
    await userEvent.click(farThumb);
    await settle(600);
    const mainRenders = drawn.filter((d) => d.lane === 'render' && d.page === farPage);
    expect(mainRenders.length).toBeGreaterThanOrEqual(1);
    expect(performance.now() - t0).toBeLessThan(2000);

    // Scrolling back to the top shows cached thumbnails immediately with zero blank flash and zero re-renders.
    list.scrollTop = 0;
    await new Promise((done) => requestAnimationFrame(done));
    await new Promise((done) => requestAnimationFrame(done));
    expect(visibleDrawn()).toBe(visibleCount());
    const scrollBackRenders = drawn.slice(drawnAfterDown).filter((d) => d.lane === 'preload' && d.scale < 1 && d.page < 3);
    expect(scrollBackRenders).toHaveLength(0);
  }), 30_000);

  it('highlights matching terms on thumbnails while searching and lights them on the reader page when clicked', () => unacted(async () => {
    if (!short) throw new Error('no book');
    book = await openSearchBook(short, { mode: 'floating', width: 1100, height: 700, theme: 'dark', page: 0 }, undefined, true);
    const { host } = book;
    await openPages(host);
    const field = one(host, '.asi-reader-side__search-field');
    await userEvent.click(field);
    await userEvent.type(field, WORDS.title);
    for (let tries = 0; tries < 60 && host.querySelectorAll('.asi-reader-side__thumb-marks .asi-reader-found').length === 0; tries++) await settle(50);
    await settle(150);

    // Only pages matching the searched term remain, and each drawn match carries highlight marks over the thumbnail.
    const matched = thumbs(host);
    expect(matched.length).toBeGreaterThanOrEqual(2);
    expect(matched.length).toBeLessThan(10);
    expect(host.querySelectorAll('.asi-reader-side__thumb-marks .asi-reader-found').length).toBeGreaterThanOrEqual(1);

    // Clicking a matching thumbnail turns to that page and highlights the matched word on the reader page with the first hit set apart.
    const target = matched[0]!;
    const targetNumber = numberOf(target);
    await userEvent.click(target);
    for (let tries = 0; tries < 60 && host.querySelectorAll('.asi-reader-marks--found .asi-reader-found[data-current]').length === 0; tries++) await settle(50);
    expect(one(host, '.asi-book-bar__where').textContent).toContain(targetNumber);
    expect(host.querySelectorAll('.asi-reader-marks--found .asi-reader-found').length).toBeGreaterThanOrEqual(1);
    expect(host.querySelectorAll('.asi-reader-marks--found .asi-reader-found[data-current]').length).toBeGreaterThanOrEqual(1);
  }), 30_000);
});
