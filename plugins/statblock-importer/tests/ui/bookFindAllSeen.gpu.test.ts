import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeAll, describe, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import '../../styles/importer.scss';
import { t } from '../../src/i18n';
import type { BookSession } from '../../src/book/BookSession';
import { PortalRoot } from '../../src/ui/common/PortalRoot';
import { ShelfFind } from '../../src/ui/shelf/ShelfFind';
import { WORDS } from '../support/searchBook';
import { browserShelf, storedIndexOf, TITLES, type BrowserShelf, type ShelfBookOf } from '../support/searchShelf';
import { openSearchBook, readySearchPdf, settle, themeOf, typeSearch, unacted, type SearchPdf } from '../support/searchStage';
import type { Theme, ToolBook, ToolBookPlace } from '../support/toolBook';

/**
 * The search of all books as it is seen, in a dark and a light theme: in a book with the other books under its own
 * results, with words that are only similar, while books are still being read, in a narrow panel, and on its own with
 * no book open (screenshots, for the eye: nothing here is asserted).
 */

let book: ToolBook | null = null;
let main: SearchPdf | null = null;
let library: ShelfBookOf[] = [];
let unread: ShelfBookOf[] = [];
let cleanup: (() => void) | null = null;

beforeAll(async () => {
  await page.viewport(1280, 800);
  document.body.style.cssText = 'margin: 0; background: rgb(47 93 58)';
  main = await readySearchPdf();
  // The book open in the panel, four others read before, and two never read: one with text, one scanned.
  library = [{ title: TITLES[0], sha256: main.sha256, pageCount: 320, stored: null }];
  for (let shift = 1; shift <= 4; shift++) {
    const pdf = await readySearchPdf({ pages: 96, shift });
    library.push({ title: TITLES[shift * 3] ?? 'Book', sha256: pdf.sha256, pageCount: 96, stored: await storedIndexOf(pdf) });
  }
  const text = await readySearchPdf({ pages: 64, shift: 5 });
  const scanned = await readySearchPdf({ pages: 12, scanned: true });
  unread = [{ title: TITLES[17], sha256: text.sha256, pageCount: 64, stored: null, pdf: text }, { title: TITLES[18], sha256: scanned.sha256, pageCount: 12, stored: null, pdf: scanned }];
}, 240_000);

afterEach(async () => {
  cleanup?.();
  cleanup = null;
  await book?.unmount();
  book = null;
});

const shot = (name: string): Promise<unknown> => page.screenshot({ path: `__screenshots__/all-${name}.png` });

/** The book in its panel with a library around it; all books are searched from the start. */
async function open(place: ToolBookPlace, books: readonly ShelfBookOf[], gate?: Promise<void>): Promise<{ opened: ToolBook; shelf: BrowserShelf }> {
  if (!main) throw new Error('no book');
  let session: BookSession | null = null;
  const shelf = browserShelf(books, () => session, gate);
  shelf.shelf.setAllBooks(true);
  const opened = await openSearchBook(main, { page: 3, ...place, shelf: () => shelf.shelf });
  session = opened.job;
  book = opened;
  cleanup = () => shelf.shelf.release();
  return { opened, shelf };
}

describe.each(['dark', 'light'] as const satisfies readonly Theme[])('the search of all books (screenshots), %s', (theme) => {
  it('in a book: the other books under its own results, a word that is only similar, and the switch off again', () => unacted(async () => {
    const { opened } = await open({ mode: 'floating', width: 1100, height: 700, theme }, library);
    await typeSearch(opened.host, WORDS.title, 900);
    await shot(`book-${theme}-1-this-book-first`);
    const list = opened.host.querySelector<HTMLElement>('.asi-book-find__list');
    if (list) list.scrollTop = list.scrollHeight;
    await settle(400);
    await shot(`book-${theme}-2-other-books`);
    await userEvent.hover(opened.host.querySelector('.asi-book-find__field') ?? opened.host);
    await userEvent.hover(opened.host.querySelector('.asi-book-find__hit[data-kind="book"]') ?? opened.host);
    await settle(200);
    await shot(`book-${theme}-3-a-book-active`);
    await typeSearch(opened.host, 'thornwaek', 900);
    await shot(`book-${theme}-4-similar-words`);
    await typeSearch(opened.host, 'brass star', 900);
    await shot(`book-${theme}-5-two-words`);
    opened.host.querySelector<HTMLElement>(`[aria-label="${t('book.find.thisBook')}"]`)?.click();
    await typeSearch(opened.host, WORDS.title, 900);
    await shot(`book-${theme}-6-this-book-only`);
  }));

  it('in a narrow panel, and while books are still being read', () => unacted(async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((done) => { release = done; });
    const { opened, shelf } = await open({ mode: 'floating', width: 534, height: 640, layout: 'single', theme }, [...library, ...unread], gate);
    await typeSearch(opened.host, WORDS.title, 1200);
    const list = opened.host.querySelector<HTMLElement>('.asi-book-find__list');
    if (list) list.scrollTop = list.scrollHeight;
    await settle(400);
    await shot(`narrow-${theme}-1-still-being-read`);
    release();
    for (let tries = 0; tries < 400 && shelf.shelf.getSnapshot().reading > 0; tries++) await settle(50);
    await settle(600);
    if (list) list.scrollTop = list.scrollHeight;
    await settle(300);
    await shot(`narrow-${theme}-2-read`);
  }));

  it('on its own, with no book open', () => unacted(async () => {
    const shelf = browserShelf(library.map((each, at) => (at === 0 ? { ...each, stored: library[1]?.stored ?? null, pageCount: 96 } : each)), () => null);
    const layer = document.body.appendChild(document.createElement('div'));
    layer.style.cssText = `${themeOf(theme)} position: fixed; inset: 0; display: grid; place-items: start center; padding-top: 110px; background: ${theme === 'dark' ? 'rgb(0 0 0 / 55%)' : 'rgb(0 0 0 / 25%)'}; font: 13px sans-serif; color: var(--text-normal);`;
    // As Obsidian draws a modal: its surface, its border and its corner.
    const modal = layer.appendChild(document.createElement('div'));
    modal.className = 'modal asi-importer asi-shelf-modal';
    modal.style.cssText = 'box-sizing: border-box; background: var(--background-primary); border: 1px solid var(--background-modifier-border-hover); border-radius: 12px; box-shadow: var(--shadow-l); --input-height: 30px;';
    const root = createRoot(modal);
    Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);
    act(() => root.render(React.createElement(PortalRoot, { host: modal, children: React.createElement(ShelfFind, { shelf: shelf.shelf, onDone: () => undefined }) })));
    Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', false);
    cleanup = () => {
      root.unmount();
      layer.remove();
      shelf.shelf.release();
    };
    await settle(700);
    await shot(`alone-${theme}-1-at-rest`);
    await userEvent.keyboard(WORDS.title);
    await settle(900);
    await userEvent.keyboard('{ArrowDown}{ArrowDown}');
    await settle(200);
    await shot(`alone-${theme}-2-typed`);
    await userEvent.keyboard('{Control>}a{/Control}zeppelin');
    await settle(700);
    await shot(`alone-${theme}-3-nothing`);
  }));
});
