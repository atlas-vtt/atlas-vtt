import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { commands, page, userEvent } from 'vitest/browser';
import '../../styles/importer.scss';
import { t } from '../../src/i18n';
import type { BookSession } from '../../src/book/BookSession';
import { contrast, screenNow, seenIn, textBox, type Box } from '../support/contrast';
import { browserShelf, storedIndexOf, TITLES, type ShelfBookOf } from '../support/searchShelf';
import { openSearchBook, readySearchPdf, settle, typeSearch, unacted, type SearchPdf } from '../support/searchStage';
import type { Theme, ToolBook } from '../support/toolBook';

/**
 * What the search of all books adds to a book's list, measured from the pixels on screen under Obsidian's default
 * themes: every text of it stands off its ground by 4.5 to 1 at least (WCAG 2 AA), the switch for all books by 3 to
 * 1 in both its states and chosen in no accent, and the bar keeps to one row with the search open.
 */

const TEXT = 4.5;
const MARK = 3;

let book: ToolBook | null = null;
let main: SearchPdf | null = null;
let library: ShelfBookOf[] = [];
let release: (() => void) | null = null;
const measured: Record<string, number> = {};

beforeAll(async () => {
  await page.viewport(1280, 800);
  document.body.style.cssText = 'margin: 0; background: rgb(47 93 58)';
  main = await readySearchPdf();
  library = [{ title: TITLES[0], sha256: main.sha256, pageCount: 320, stored: null }];
  for (let shift = 1; shift <= 2; shift++) {
    const pdf = await readySearchPdf({ pages: 64, shift });
    library.push({ title: TITLES[shift * 3] ?? 'Book', sha256: pdf.sha256, pageCount: 64, stored: await storedIndexOf(pdf) });
  }
  const scanned = await readySearchPdf({ pages: 8, scanned: true });
  library.push({ title: TITLES[18], sha256: scanned.sha256, pageCount: 8, stored: null, pdf: scanned });
}, 240_000);

afterEach(async () => {
  release?.();
  release = null;
  await book?.unmount();
  book = null;
  await commands.writeFile('plugins/statblock-importer/tests/ui/__screenshots__/find-all-contrast.json', JSON.stringify(measured, null, 1)).catch(() => undefined);
});

function one(root: ParentNode, selector: string): HTMLElement {
  const element = root.querySelector<HTMLElement>(selector);
  if (!element) throw new Error(`nothing at ${selector}`);
  return element;
}

const boxOf = (element: Element): Box => {
  const { left, top, right, bottom } = element.getBoundingClientRect();
  return { left, top, right, bottom };
};

describe.each(['dark', 'light'] as const satisfies readonly Theme[])('the search of all books as it is seen, %s', (theme) => {
  it('sets every text it adds off its ground by 4.5 to 1, and its switch by 3 to 1 in both states, chosen in no accent', () => unacted(async () => {
    if (!main) throw new Error('no book');
    let session: BookSession | null = null;
    const { shelf } = browserShelf(library, () => session);
    release = () => shelf.release();
    const opened = await openSearchBook(main, { mode: 'floating', width: 1100, height: 700, theme, page: 3, shelf: () => shelf });
    session = opened.job;
    book = opened;
    const { host } = opened;
    const under: [string, number][] = [];
    const hold = (name: string, box: Box, least: number, screen: Awaited<ReturnType<typeof screenNow>>): void => {
      const ratio = Math.round(seenIn(screen, box).ratio * 100) / 100;
      measured[`${theme} ${name}`] = ratio;
      if (ratio < least) under.push([name, ratio]);
    };
    // A word that is in no book as typed: every result is a similar word, and the other books follow at once.
    await typeSearch(host, 'thornwaek', 900);
    const field = one(host, '.asi-book-find__field');
    const off = one(field, `[aria-label="${t('book.find.allBooks')}"]`);
    hold('switch, off', boxOf(one(off, 'svg')), MARK, await screenNow());
    // One row of bar with the search open, as before it was opened.
    expect(one(host, '.asi-reader-bar').getBoundingClientRect().height).toBeLessThan(64);
    await userEvent.click(off);
    for (let tries = 0; tries < 200 && (shelf.getSnapshot().loading > 0 || shelf.getSnapshot().reading > 0 || !host.querySelector('.asi-book-find__note')); tries++) await settle(50);
    await settle(500);
    const list = one(host, '.asi-book-find__list');
    list.scrollTop = list.scrollHeight;
    await userEvent.hover(one(host, '.asi-reader-page'));
    await settle(400);
    let screen = await screenNow();
    const on = one(field, `[aria-label="${t('book.find.thisBook')}"]`);
    expect(on.getAttribute('aria-pressed')).toBe('true');
    const pressed = seenIn(screen, boxOf(on));
    hold('switch, on', boxOf(one(on, 'svg')), MARK, screen);
    expect(Math.max(...pressed.ground) - Math.min(...pressed.ground)).toBeLessThanOrEqual(4);
    expect(contrast(pressed.ground, seenIn(screen, { ...boxOf(field), left: boxOf(field).left + 40, right: boxOf(field).left + 46 }).ground)).toBeGreaterThanOrEqual(1.15);
    const books = [...host.querySelectorAll<HTMLElement>('.asi-book-find__hit[data-kind="book"]')];
    const named = books.at(-1);
    const line = [...host.querySelectorAll<HTMLElement>('.asi-book-find__hit[data-in-book][data-kind="text"]')].at(-1);
    if (!named || !line) throw new Error('rows are missing');
    hold('book name', textBox(one(named, '.asi-book-find__label')), TEXT, screen);
    hold('book count', textBox(one(named, '.asi-book-find__tally')), TEXT, screen);
    hold('line of another book', textBox(one(line, 'mark')), TEXT, screen);
    hold('page of a line of another book', textBox(one(line, '.asi-book-find__page')), TEXT, screen);
    hold('scanned books', textBox(one(host, '.asi-book-find__note')), TEXT, screen);
    list.scrollTop = 0;
    await settle(400);
    screen = await screenNow();
    const similar = [...host.querySelectorAll<HTMLElement>('.asi-book-find__section')].find((section) => section.textContent?.startsWith(t('book.find.similar')));
    if (!similar) throw new Error('no similar words');
    hold('similar words', textBox(one(similar, 'span')), TEXT, screen);
    // The book's name under the pointer is the active row, on the same neutral ground as any.
    list.scrollTop = list.scrollHeight;
    await settle(300);
    // The rows were mounted anew as the list was scrolled: the book's row is found again.
    const again = [...host.querySelectorAll<HTMLElement>('.asi-book-find__hit[data-kind="book"]')].at(-1);
    if (!again) throw new Error('no book');
    await userEvent.hover(field);
    await userEvent.hover(again);
    await settle(300);
    screen = await screenNow();
    expect(again.getAttribute('aria-selected')).toBe('true');
    hold('active book name', textBox(one(again, '.asi-book-find__label')), TEXT, screen);
    hold('active book count', textBox(one(again, '.asi-book-find__tally')), TEXT, screen);
    expect(under).toEqual([]);
  }));
});
