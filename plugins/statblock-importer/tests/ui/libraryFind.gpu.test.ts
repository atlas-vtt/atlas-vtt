import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { commands, page } from 'vitest/browser';
import '../../styles/importer.scss';
import '../support/obsidianDom';
import { t } from '../../src/i18n';
import type { BookSession } from '../../src/book/BookSession';
import { LibrarySearches } from '../../src/plugin/LibrarySearches';
import { offsetNumbers } from '../../src/read/pageNumbers';
import type { Shelf } from '../../src/shelf/Shelf';
import type { LibraryFindParts } from '../../src/ui/shelf/LibraryFindIn';
import { OBSIDIAN } from '../support/kitStage';
import { WORDS } from '../support/searchBook';
import { browserShelf, storedIndexOf, TITLES, type ShelfBookOf } from '../support/searchShelf';
import { openSearchBook, readySearchPdf, settle, unacted, type SearchPdf } from '../support/searchStage';
import type { Theme, ToolBook } from '../support/toolBook';

/**
 * The search of the books' text under Atlas's books on its Books tab, in Chromium, in a stand-in for Atlas's content
 * (a box that scrolls, its books over the box it hands in): typed on, it lists each book with its results, the match
 * marked and the printed page named; what it found fades while the next query is looked up; a result pressed opens its
 * book at that page with the search's marks. Over twenty books of 320 pages it is timed, and so is scrolling a list
 * of thousands of results. What was measured is written beside the screenshots.
 */

const BOOKS = 20;
const PAGES = 320;
/** Every page of the invented book prints its number ten past its count in the file. */
const PRINTED = 10;
/** The first books' answers are on screen this soon after the last key. */
const FIRST_MS = 200;
const NO_COVERS: ReadonlySet<string> = new Set();

let pdf: SearchPdf | null = null;
let library: ShelfBookOf[] = [];
let book: ToolBook | null = null;
let cleanup: (() => void)[] = [];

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

interface AtlasBox {
  readonly scroller: HTMLElement;
  readonly host: HTMLElement;
  readonly closed: ReturnType<typeof vi.fn>;
  readonly search: (query: string) => void;
  /** Types `query` a key at a time, as Atlas hands on each key. */
  readonly type: (query: string, keyMs?: number) => Promise<void>;
}

/** Atlas's content as it stands on the Books tab, 900 by 640, with its books in a row over the box it hands in. */
function atlasBox(shelf: Shelf, theme: Theme): AtlasBox {
  const ground = document.body.appendChild(document.createElement('div'));
  ground.style.cssText = `${OBSIDIAN[theme]} position: absolute; inset: 0; padding: 24px;`;
  const scroller = ground.createDiv();
  scroller.style.cssText = 'position: relative; width: 900px; height: 640px; overflow-y: auto; padding: 0 16px; box-sizing: border-box;';
  const books = scroller.createDiv({ text: 'Atlas\'s books whose names hold the search' });
  books.style.cssText = 'height: 180px; color: var(--text-muted);';
  const host = scroller.createDiv();
  const closed = vi.fn();
  const listed = { books: library.map((each) => ({ sha256: each.sha256, collectionId: 'Monsters' })) };
  const parts: LibraryFindParts = {
    shelf,
    library: { getSnapshot: () => listed, subscribe: () => () => undefined } as never,
    covers: { getSnapshot: () => NO_COVERS, subscribe: () => () => undefined, src: () => '' },
    numbers: (held) => offsetNumbers(held.book.pageCount, PRINTED),
    closeManager: closed,
  };
  const searches = new LibrarySearches(parts);
  let remove: (() => void) | null = null;
  cleanup.push(() => remove?.(), () => shelf.release(), () => ground.remove());
  const search = (query: string): void => {
    remove = searches.search(query, 'Monsters', host);
  };
  const type = async (query: string, keyMs = 70): Promise<void> => {
    for (let typed = 1; typed <= query.length; typed++) {
      search(query.slice(0, typed));
      await settle(keyMs);
    }
  };
  return { scroller, host, closed, search, type };
}

const rows = (host: HTMLElement, kind?: string): HTMLElement[] => [...host.querySelectorAll<HTMLElement>(`.asi-library-find__row${kind ? `[data-kind="${kind}"]` : ''}`)];
const stale = (host: HTMLElement): boolean => host.querySelector('.asi-library-find[data-stale]') !== null;

async function settled(host: HTMLElement, books: number): Promise<void> {
  for (let tries = 0; tries < 600 && (stale(host) || rows(host, 'book').length < books); tries++) await settle(10);
  await settle(300);
}

describe.each(['dark', 'light'] as const satisfies readonly Theme[])('the search of the books\' text as it is seen, %s', (theme) => {
  it('lists each book with its count and best few, the match marked in the full colour and the printed page named', () => unacted(async () => {
    const { shelf } = browserShelf(library.slice(0, 3), () => null);
    const box = atlasBox(shelf, theme);
    await box.type(WORDS.title);
    await settled(box.host, 3);
    await page.screenshot({ path: `__screenshots__/library-find-${theme}.png` });

    expect(box.host.querySelector('.asi-library-find__head h3')?.textContent).toBe(t('library.find.inText'));
    expect(rows(box.host, 'book').map((row) => row.querySelector('.asi-library-find__title')?.textContent)).toEqual(library.slice(0, 3).map((each) => each.title).sort((a, b) => a.localeCompare(b)));
    const hit = rows(box.host, 'text')[0];
    const mark = hit?.querySelector('mark');
    expect(mark?.textContent?.toLowerCase()).toBe(WORDS.title);
    if (!hit || !mark) throw new Error('no result');
    // The match stands out of its line by colour and weight, as in a book's own list.
    expect(getComputedStyle(mark).color).not.toBe(getComputedStyle(hit).color);
    expect(Number(getComputedStyle(mark).fontWeight)).toBeGreaterThanOrEqual(600);
    const label = hit.querySelector('.asi-book-find__page')?.textContent ?? '';
    expect(label).toMatch(new RegExp(`^${t('book.find.page', { page: '(\\d+)' }).replace('.', '\\.')}$`));
    // Each result's line starts where its book's name does, past the cover.
    const title = rows(box.host, 'book')[0]?.querySelector('.asi-library-find__title');
    const line = hit.querySelector('.asi-book-find__line');
    expect(Math.abs((line?.getBoundingClientRect().left ?? 0) - (title?.getBoundingClientRect().left ?? 99))).toBeLessThan(2);
  }));
});

describe('the search of the books\' text as it is used', () => {
  it('fades what it found while the next query is looked up, in place, then shows that query\'s', () => unacted(async () => {
    const { shelf } = browserShelf(library.slice(0, 3), () => null);
    const box = atlasBox(shelf, 'dark');
    await box.type(WORDS.common);
    await settled(box.host, 3);
    const first = rows(box.host, 'text')[0];
    box.search(WORDS.title);
    await settle(16);
    expect(stale(box.host)).toBe(true);
    expect(getComputedStyle(rows(box.host, 'text')[0] ?? box.host).opacity).toBe('0.6');
    expect(getComputedStyle(rows(box.host, 'book')[0] ?? box.host).opacity).toBe('1');
    await page.screenshot({ path: '__screenshots__/library-find-stale.png' });
    await settled(box.host, 3);
    expect(stale(box.host)).toBe(false);
    expect(rows(box.host, 'text')[0]?.querySelector('mark')?.textContent?.toLowerCase()).toBe(WORDS.title);
    expect(first?.isConnected).toBe(false);
  }));

  it('opens its book at the page of a result pressed, the search\'s query in the book\'s field, with Atlas\'s asset manager closed first', () => unacted(async () => {
    if (!pdf) throw new Error('no book');
    let session: BookSession | null = null;
    const { shelf } = browserShelf(library.slice(0, 3), () => session);
    const opened = await openSearchBook(pdf, { mode: 'floating', width: 1100, height: 700, page: 0, shelf: () => shelf });
    book = opened;
    session = opened.job;
    const box = atlasBox(shelf, 'dark');
    await box.type(WORDS.rare);
    await settled(box.host, 1);
    const ours = rows(box.host).findIndex((row) => row.dataset.kind === 'book' && row.textContent?.includes(TITLES[0]));
    const hit = rows(box.host).slice(ours + 1).find((row) => row.dataset.kind === 'text');
    const printed = Number(/(\d+)/.exec(hit?.querySelector('.asi-book-find__page')?.textContent ?? '')?.[1]);
    hit?.click();
    await settle(600);
    expect(box.closed).toHaveBeenCalledTimes(1);
    const pageNow = opened.job.reader.store.getState().page;
    // The page printed `printed` is the file's page `printed - PRINTED`, counted from one; a spread shows it beside another.
    expect(Math.abs(pageNow - (printed - PRINTED - 1))).toBeLessThanOrEqual(1);
    expect(opened.host.querySelector<HTMLInputElement>('.asi-book-find input')?.value).toBe(WORDS.rare);
  }));
});

describe('the search of the books\' text over twenty books of 320 pages', () => {
  it('answers within 200 ms of the last key, blocks the page for no long task, and scrolls thousands of results mounting only those in view', () => unacted(async () => {
    const { shelf } = browserShelf(library, () => null);
    const box = atlasBox(shelf, 'dark');
    const long: string[] = [];
    let phase = 'indexes into memory';
    const tasks = new PerformanceObserver((entries) => long.push(...entries.getEntries().map((entry) => `${phase}: ${Math.round(entry.duration)} ms`)));
    tasks.observe({ type: 'longtask', buffered: false });
    box.search('w');
    for (let tries = 0; tries < 2000 && (shelf.getSnapshot().books.length < BOOKS || shelf.getSnapshot().loading > 0); tries++) await settle(10);
    await settle(300);

    const answers: Record<string, { first: number | null; all: number | null; height: number }> = {};
    for (const query of [WORDS.common, WORDS.title, 'brass star', WORDS.nowhere]) {
      phase = query;
      box.search('');
      await settle(50);
      let [first, last, lastKey, count] = [0, 0, 0, ''];
      const seen = new MutationObserver(() => {
        const now = performance.now();
        if (first === 0 && rows(box.host, 'book').length > 0 && !stale(box.host)) first = now;
        const counted = box.host.querySelector('.asi-library-find__count')?.textContent ?? '';
        if (counted !== count) [count, last] = [counted, now];
      });
      seen.observe(box.host, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['data-stale'] });
      for (let typed = 1; typed <= query.length; typed++) {
        box.search(query.slice(0, typed));
        lastKey = performance.now();
        await settle(70);
      }
      await settle(1200);
      seen.disconnect();
      // Only the rows in view are mounted: the list's height says how many there are.
      const height = box.host.querySelector('.asi-library-find__list')?.getBoundingClientRect().height ?? 0;
      answers[query] = { first: first === 0 ? null : Math.round(first - lastKey), all: last === 0 ? null : Math.round(last - lastKey), height: Math.round(height) };
    }

    // Every book's every result of the commonest word, then the list scrolled through, a stretch each frame.
    phase = 'show all';
    box.search(WORDS.common);
    await settled(box.host, 1);
    for (let more = rows(box.host, 'more').find((row) => row.textContent !== t('library.find.showFewer')); more; more = rows(box.host, 'more').find((row) => row.textContent !== t('library.find.showFewer'))) {
      more.click();
      await settle(60);
    }
    await settle(800);
    const listHeight = box.host.querySelector<HTMLElement>('.asi-library-find__list')?.getBoundingClientRect().height ?? 0;
    phase = 'scroll';
    const frames: number[] = [];
    let mounted = 0;
    let before = performance.now();
    for (let frame = 0; frame < 240; frame++) {
      box.scroller.scrollTop += 600;
      await new Promise((done) => requestAnimationFrame(done));
      const now = performance.now();
      frames.push(now - before);
      before = now;
      mounted = Math.max(mounted, rows(box.host).length);
    }
    tasks.disconnect();
    const sorted = [...frames].sort((a, b) => a - b);
    const report = {
      books: BOOKS, pages: BOOKS * PAGES, answers, longTasks: long,
      scroll: { listHeightPx: Math.round(listHeight), results: Math.round(listHeight / 30), frames: frames.length, medianMs: Math.round((sorted[frames.length >> 1] ?? 0) * 10) / 10, p95Ms: Math.round((sorted[Math.floor(frames.length * 0.95)] ?? 0) * 10) / 10, maxMs: Math.round((sorted.at(-1) ?? 0) * 10) / 10, mostRowsMounted: mounted },
    };
    await commands.writeFile('plugins/statblock-importer/tests/ui/__screenshots__/library-find-fast.json', JSON.stringify(report, null, 1)).catch(() => undefined);

    for (const query of [WORDS.common, WORDS.title]) {
      // Every book with its name, its best five and the row that shows all: a book's row 44 px and the room over it 8, any other 30.
      expect(answers[query]?.height, query).toBe(BOOKS * (44 + 6 * 30) + (BOOKS - 1) * 8);
    }
    for (const query of [WORDS.common, WORDS.title, 'brass star']) expect(answers[query]?.first ?? Infinity, query).toBeLessThanOrEqual(FIRST_MS);
    expect(answers['brass star']?.height).toBeGreaterThan(BOOKS * 44);
    expect(answers[WORDS.nowhere]?.height).toBe(0);
    expect(listHeight).toBeGreaterThan(30 * 2000);
    expect(mounted).toBeLessThan(80);
    expect(long).toEqual([]);
  }));
});
