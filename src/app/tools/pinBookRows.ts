import { setIcon } from 'obsidian';
import { t } from '../i18n';
import { bookName, type BookAsset } from '../books/bookTypes';

/**
 * The rows of the note pin search that link a book's page: a book of the library, picked like a note with headings
 * (its name and `#`, then the page's number), and the page a pasted or dropped book link names.
 */

/** The books whose name holds `needle`, lower case. */
export function booksMatching(books: readonly BookAsset[], needle: string): BookAsset[] {
  return books.filter((book) => bookName(book).toLowerCase().includes(needle));
}

/**
 * The book whose pages `name#` lists: the one picked from the results, else the one of exactly that name, unless a
 * note has that name too, whose headings `name#` lists as it always did.
 */
export function bookNamed(books: readonly BookAsset[], name: string, picked: BookAsset | null, noteNamed: boolean): BookAsset | null {
  if (picked && bookName(picked) === name) return picked;
  if (noteNamed) return null;
  const lower = name.toLowerCase();
  return books.find((book) => bookName(book).toLowerCase() === lower) ?? null;
}

/** The library's book of id `id`, if it holds one. */
export function bookOf(books: readonly BookAsset[], id: string): BookAsset | null {
  return books.find((book) => book.id === id) ?? null;
}

/** The page number typed after a book's `#`; null for anything but a whole number from 1. */
export function typedPage(text: string): number | null {
  const trimmed = text.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const page = Number(trimmed);
  return page >= 1 && Number.isSafeInteger(page) ? page : null;
}

/** A book's row, which lists its pages when picked. */
export function fillBookRow(item: HTMLElement, book: BookAsset): void {
  setIcon(item.createDiv({ cls: 'pin-result-icon' }), 'book');
  item.createSpan({ cls: 'pin-result-name', text: bookName(book) });
  item.createSpan({ cls: 'pin-result-badge is-book', text: t('pin.search.book') });
}

/** The row of a book's page, which links the pin to it. */
export function fillPageRow(item: HTMLElement, book: BookAsset, page: number): void {
  setIcon(item.createDiv({ cls: 'pin-result-icon' }), 'file');
  item.createSpan({ cls: 'pin-result-name', text: t('pin.bookPage', { page }) });
  item.createSpan({ cls: 'pin-header-file', text: bookName(book) });
}

/** Lets a dragged book link dropped anywhere on the picker fill its search field and show the page. */
export function acceptBookLinkDrop(container: HTMLElement, search: HTMLInputElement, onDrop: () => void): void {
  container.addEventListener('dragover', (event) => {
    if (!event.dataTransfer?.types.includes('text/plain')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  });
  container.addEventListener('drop', (event) => {
    const text = event.dataTransfer?.getData('text/plain')?.trim();
    if (!text) return;
    event.preventDefault();
    search.value = text;
    search.focus();
    onDrop();
  });
}
