import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { commands, page, userEvent } from 'vitest/browser';
import '../../styles/importer.scss';
import { WORDS } from '../support/searchBook';
import { openSearchBook, readySearchPdf, settle, typeSearch, unacted, type SearchPdf } from '../support/searchStage';
import type { ToolBook } from '../support/toolBook';

/**
 * The search's marks as a query is typed, in a real browser over the invented rule book of 320 pages read by the
 * plugin's own PDF worker: every match on the pages in view is marked soon after the last key, without Enter, none set
 * apart and the view where it was, for the whole book and for F alike; Enter then sets one apart and steps on. No task
 * of the typing blocks the page for 50 ms. What was measured is written beside the screenshots.
 */

/** The marks are on the pages this soon after the last key. */
const MARKED_MS = 400;

let book: ToolBook | null = null;
let pdf: SearchPdf | null = null;

beforeAll(async () => {
  await page.viewport(1280, 800);
  document.body.style.cssText = 'margin: 0; background: rgb(47 93 58)';
  pdf = await readySearchPdf();
}, 240_000);

afterEach(async () => {
  await book?.unmount();
  book = null;
});

const shownPages = (host: HTMLElement): string[] => [...host.querySelectorAll('.asi-reader-page[data-reader-page]')].map((each) => each.getAttribute('data-reader-page') ?? '');
/** The matches marked on each page shown, and how many of them are set apart. */
const marksOn = (host: HTMLElement): { readonly pages: number[]; readonly current: number } => ({
  pages: [...host.querySelectorAll('.asi-reader-page[data-reader-page]')].map((each) => each.querySelectorAll('.asi-reader-found').length),
  current: host.querySelectorAll('.asi-reader-found[data-current]').length,
});
const currentBox = (host: HTMLElement): string => {
  const box = host.querySelector('.asi-reader-found[data-current]')?.getBoundingClientRect();
  return box ? `${Math.round(box.left)},${Math.round(box.top)}` : '';
};

interface Typed {
  /** From the last key to the first marks on the pages; `null` where none came. */
  readonly markedMs: number | null;
  readonly longTasks: number[];
  /** The longest time between two frames drawn while typing and after it, for the report. */
  readonly longestFrameMs: number;
}

/** Types `query` key by key into the open field and times the marks from the last key. */
async function typed(host: HTMLElement, query: string): Promise<Typed> {
  let lastKey = 0;
  let marked = 0;
  const key = (): void => {
    lastKey = performance.now();
    marked = 0;
  };
  document.addEventListener('keydown', key, true);
  const seen = new MutationObserver(() => {
    if (marked === 0 && host.querySelector('.asi-reader-found')) marked = performance.now();
  });
  seen.observe(host, { subtree: true, childList: true });
  const long: number[] = [];
  const tasks = new PerformanceObserver((entries) => long.push(...entries.getEntries().map((entry) => Math.round(entry.duration))));
  tasks.observe({ type: 'longtask', buffered: false });
  let longest = 0;
  let frames = true;
  let previous = performance.now();
  const frame = (now: number): void => {
    longest = Math.max(longest, now - previous);
    previous = now;
    if (frames) requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  await userEvent.keyboard(query);
  await settle(900);
  frames = false;
  tasks.disconnect();
  seen.disconnect();
  document.removeEventListener('keydown', key, true);
  return { markedMs: marked === 0 ? null : Math.round(marked - lastKey), longTasks: long, longestFrameMs: Math.round(longest) };
}

const report: Record<string, unknown> = {};

describe('the marks of a query as it is typed', () => {
  it('marks every match on the pages in view without Enter, none set apart and the view still; Enter sets one apart and steps on', () => unacted(async () => {
    if (!pdf) throw new Error('no book');
    book = await openSearchBook(pdf, { mode: 'floating', width: 1100, height: 700, page: 9 });
    const { host } = book;
    await typeSearch(host, '', 0);
    const before = shownPages(host);
    const typing = await typed(host, WORDS.common);
    const live = { shown: shownPages(host), marks: marksOn(host) };
    await page.screenshot({ path: '__screenshots__/find-live-marks.png' });
    report.wholeBook = typing;

    await userEvent.keyboard('{Enter}');
    await settle(900);
    const first = { marks: marksOn(host).current, at: currentBox(host) };
    await userEvent.keyboard('{Enter}');
    await settle(900);
    const second = { marks: marksOn(host).current, at: currentBox(host) };

    expect(typing.markedMs ?? Infinity).toBeLessThanOrEqual(MARKED_MS);
    expect(live.shown).toEqual(before);
    expect([live.marks.pages.every((count) => count > 0), live.marks.current]).toEqual([true, 0]);
    expect([first.marks, second.marks, first.at !== second.at]).toEqual([1, 1, true]);
    expect(typing.longTasks).toEqual([]);
  }));

  it('marks the pages F holds the search to as it is typed, with no results list, and steps them on Enter and Shift+Enter', () => unacted(async () => {
    if (!pdf) throw new Error('no book');
    book = await openSearchBook(pdf, { mode: 'floating', width: 1100, height: 700, page: 9 });
    const { host } = book;
    const before = shownPages(host);
    expect(book.press('f')).toBe(true);
    await settle(200);
    const typing = await typed(host, WORDS.common);
    const live = { shown: shownPages(host), marks: marksOn(host), results: host.querySelector('.asi-book-find__results') };
    report.findPage = typing;

    await userEvent.keyboard('{Enter}');
    await settle(900);
    const first = { shown: shownPages(host), current: marksOn(host).current, at: currentBox(host), results: host.querySelector('.asi-book-find__results') };
    await userEvent.keyboard('{Enter}');
    await settle(900);
    const second = { shown: shownPages(host), current: marksOn(host).current, at: currentBox(host), results: host.querySelector('.asi-book-find__results') };
    await userEvent.keyboard('{Shift>}{Enter}{/Shift}');
    await settle(900);
    const back = { shown: shownPages(host), current: marksOn(host).current, at: currentBox(host), results: host.querySelector('.asi-book-find__results') };
    await commands.writeFile('plugins/statblock-importer/tests/ui/__screenshots__/find-live-marks.json', JSON.stringify(report, null, 1)).catch(() => undefined);

    expect(typing.markedMs ?? Infinity).toBeLessThanOrEqual(MARKED_MS);
    expect([live.shown, live.marks.pages.every((count) => count > 0), live.marks.current, live.results]).toEqual([before, true, 0, null]);
    expect([first.shown, second.shown, back.shown, first.current, second.current, back.current, first.at !== second.at, back.at === first.at, first.results, second.results, back.results]).toEqual([
      before, before, before, 1, 1, 1, true, true, null, null, null,
    ]);
    expect(typing.longTasks).toEqual([]);
  }));
});
