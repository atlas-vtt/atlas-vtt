import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { act } from 'react';
import { page, userEvent } from 'vitest/browser';
import '../../styles/importer.scss';
import { t } from '../../src/i18n';
import type { BookSession } from '../../src/book/BookSession';
import { WORDS } from '../support/searchBook';
import { browserShelf, storedIndexOf, TITLES, type BrowserShelf, type ShelfBookOf } from '../support/searchShelf';
import { openSearchBook, readySearchPdf, settle, typeSearch, unacted, type SearchPdf } from '../support/searchStage';
import { notedHighlight } from '../support/shelfRecords';
import type { ToolBook } from '../support/toolBook';

/**
 * The notes on the highlights in the book's search, in a real browser over a real PDF: a word only a note holds is
 * listed under "Your notes" with the word set apart and the highlight's page, and a press turns to the highlight with
 * its popover and the note in it; searched in all books, another book's note leads that book's results and a press
 * opens that book with the note handed to it.
 */

/** A word that no page of the invented books holds. */
const ONLY_IN_NOTES = 'quillfeather';
const NOTE = `Bring the ${ONLY_IN_NOTES} to the ${WORDS.common} at the ford.`;

let main: SearchPdf | null = null;
let other: ShelfBookOf | null = null;
let book: ToolBook | null = null;
let shelf: BrowserShelf | null = null;

beforeAll(async () => {
  await page.viewport(1280, 800);
  document.body.style.cssText = 'margin: 0; background: rgb(47 93 58)';
  main = await readySearchPdf();
  const pdf = await readySearchPdf({ pages: 24, shift: 2 });
  other = { title: TITLES[4], sha256: pdf.sha256, pageCount: 24, stored: await storedIndexOf(pdf), highlights: [notedHighlight('elsewhere', 7, `The ${ONLY_IN_NOTES} is hidden here.`, { text: 'A line of the book' })] };
}, 240_000);

afterEach(async () => {
  shelf?.shelf.setAllBooks(false);
  shelf?.shelf.release();
  shelf = null;
  await book?.unmount();
  book = null;
});

async function opened(all: boolean): Promise<ToolBook> {
  if (!main || !other) throw new Error('no books');
  let session: BookSession | null = null;
  const library = browserShelf([{ title: TITLES[0], sha256: main.sha256, pageCount: 320, stored: null }, other], () => session);
  shelf = library;
  library.shelf.setAllBooks(all);
  const one = await openSearchBook(main, { mode: 'floating', width: 1100, height: 700, page: 0, layout: 'single', shelf: () => library.shelf });
  session = one.job;
  book = one;
  act(() => one.job.reader.edit({ type: 'highlight', highlight: notedHighlight('here', 5, NOTE, { text: 'A line of page six' }) }));
  await settle(300);
  return one;
}

const noteRows = (host: HTMLElement): HTMLElement[] => [...host.querySelectorAll<HTMLElement>('.asi-book-find__hit[data-kind="note"]')];

describe('the notes in the book\'s search, in a real browser', () => {
  it('lists a word only a note holds under "Your notes", set apart, with its page, and opens the highlight with its note at a press', () => unacted(async () => {
    const one = await opened(false);
    await typeSearch(one.host, ONLY_IN_NOTES, 900);
    const [row] = noteRows(one.host);
    const shown = [
      one.host.querySelector('.asi-book-find__section')?.textContent,
      noteRows(one.host).length,
      row?.querySelector('mark')?.textContent,
      row?.querySelector('.asi-book-find__passage')?.textContent,
      row?.querySelector('.asi-book-find__page')?.textContent,
      row?.getAttribute('aria-selected'),
    ];
    await page.screenshot({ path: '__screenshots__/notes-1-listed.png' });
    if (row) await userEvent.click(row);
    await settle(900);
    const popover = one.host.querySelector('.asi-reader-popover');
    expect([...shown, one.host.querySelector('.asi-reader-page[data-reader-page="5"]') !== null, popover?.querySelector<HTMLTextAreaElement>('.asi-reader-note__field')?.value, one.host.querySelector('.asi-book-find__list')]).toEqual([
      `${t('book.find.notes')}1`, 1, ONLY_IN_NOTES, 'A line of page six', t('book.find.page', { page: '6' }), 'true', true, NOTE, null,
    ]);
    await page.screenshot({ path: '__screenshots__/notes-2-opened.png' });
  }));

  it('lists another book\'s note first under that book when all books are searched, and opens that book with the note handed to it', () => unacted(async () => {
    const one = await opened(true);
    await typeSearch(one.host, ONLY_IN_NOTES, 1200);
    const rows = [...one.host.querySelectorAll<HTMLElement>('.asi-book-find__hit')].map((row) => `${row.dataset.kind ?? ''}${row.dataset.inBook === undefined ? '' : ' in book'}: ${row.querySelector('.asi-book-find__label, mark')?.textContent ?? ''}`);
    await page.screenshot({ path: '__screenshots__/notes-3-all-books.png' });
    const [, there] = noteRows(one.host);
    if (there) await userEvent.click(there);
    const handed = shelf?.shelf.take(other?.sha256 ?? '');
    expect([rows, shelf?.shown, handed?.query, handed?.hit?.kind === 'note' ? [handed.hit.id, handed.hit.page] : null]).toEqual([
      [`note: ${ONLY_IN_NOTES}`, `book: ${TITLES[4]}`, `note in book: ${ONLY_IN_NOTES}`], [other?.sha256], ONLY_IN_NOTES, ['elsewhere', 7],
    ]);
  }));
});
