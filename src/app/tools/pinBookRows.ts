import { setIcon } from 'obsidian';
import { t } from '../i18n';
import type { BookBookmark } from '../api/apiBookTypes';
import { bookName, type BookAsset } from '../books/bookTypes';
import type { BookPageLink } from '../types/pinLinkTypes';

/**
 * The rows of the note pin search that link a book's page: a book of the library, picked like a note with headings
 * (its name and `#`, then the page's number or one of its bookmarks), a named bookmark found directly in top-level
 * search, and the page a pasted or dropped book link names.
 */

export interface BookBookmarkMatch {
  readonly book: BookAsset;
  readonly bookmark: BookBookmark;
}

function matchesNeedle(haystack: string, needle: string): boolean {
  if (needle === '' || haystack.includes(needle)) return true;
  const words = needle.trim().split(/\s+/);
  return words.length > 1 && words.every((word) => haystack.includes(word));
}

/** The books whose name holds `needle`, lower case. */
export function booksMatching(books: readonly BookAsset[], needle: string): BookAsset[] {
  return books.filter((book) => bookName(book).toLowerCase().includes(needle));
}

/** Named bookmarks of library books matching `needle` (lower case) by bookmark name or `bookName bookmarkName`. */
export function bookmarksMatching(books: readonly BookAsset[], bookmarks: readonly BookBookmark[], needle: string): BookBookmarkMatch[] {
  const byId = new Map(books.map((book) => [book.id, book]));
  const matches: BookBookmarkMatch[] = [];
  for (const bookmark of bookmarks) {
    if (bookmark.name === '') continue;
    const book = byId.get(bookmark.bookId);
    if (!book) continue;
    const lowerName = bookmark.name.toLowerCase();
    const combined = `${bookName(book)} ${bookmark.name}`.toLowerCase();
    if (matchesNeedle(lowerName, needle) || matchesNeedle(combined, needle)) matches.push({ book, bookmark });
  }
  return matches;
}

/** Bookmarks of `book` (named and unnamed) matching `afterHash` by bookmark name or page number. */
export function bookBookmarksMatching(book: BookAsset, bookmarks: readonly BookBookmark[], afterHash: string): BookBookmark[] {
  const needle = afterHash.trim().toLowerCase();
  return bookmarks.filter((bookmark) => {
    if (bookmark.bookId !== book.id) return false;
    if (needle === '') return true;
    return (bookmark.name !== '' && matchesNeedle(bookmark.name.toLowerCase(), needle)) || String(bookmark.page).includes(needle);
  });
}

/** Whether any library book or named bookmark carries `lowerName` (lower case) exactly. */
export function hasExactBookOrBookmark(books: readonly BookAsset[], bookmarks: readonly BookBookmark[], lowerName: string): boolean {
  if (books.some((book) => bookName(book).toLowerCase() === lowerName)) return true;
  const ids = new Set(books.map((book) => book.id));
  return bookmarks.some((bookmark) => bookmark.name !== '' && ids.has(bookmark.bookId) && bookmark.name.toLowerCase() === lowerName);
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

/** A named bookmark row in top-level search, linking directly to the bookmarked page. */
export function fillBookmarkRow(item: HTMLElement, book: BookAsset, bookmark: BookBookmark): void {
  setIcon(item.createDiv({ cls: 'pin-result-icon' }), 'bookmark');
  item.createSpan({ cls: 'pin-result-name', text: bookmark.name });
  item.createSpan({ cls: 'pin-header-file', text: `${bookName(book)} · ${t('pin.bookPage', { page: bookmark.page })}` });
  item.createSpan({ cls: 'pin-result-badge is-bookmark', text: t('pin.search.bookmark') });
}

/** A bookmark row inside `BookName#`, supporting both named and unnamed bookmarks. */
export function fillBookBookmarkRow(item: HTMLElement, book: BookAsset, bookmark: BookBookmark): void {
  setIcon(item.createDiv({ cls: 'pin-result-icon' }), 'bookmark');
  if (bookmark.name !== '') {
    item.createSpan({ cls: 'pin-result-name', text: bookmark.name });
    item.createSpan({ cls: 'pin-header-file', text: t('pin.bookPage', { page: bookmark.page }) });
  } else {
    item.createSpan({ cls: 'pin-result-name', text: t('pin.bookPage', { page: bookmark.page }) });
    item.createSpan({ cls: 'pin-header-file', text: bookName(book) });
  }
}

/** The row of a book's page, which links the pin to it. */
export function fillPageRow(item: HTMLElement, book: BookAsset, page: number): void {
  setIcon(item.createDiv({ cls: 'pin-result-icon' }), 'file');
  item.createSpan({ cls: 'pin-result-name', text: t('pin.bookPage', { page }) });
  item.createSpan({ cls: 'pin-header-file', text: bookName(book) });
}

/** Renders the rows inside `BookName#...` (or a pasted book link): exact page first, then matching bookmarks, else hint. */
export function renderBookPageResults(
  results: HTMLElement,
  book: BookAsset,
  pasted: BookPageLink | null,
  afterHash: string,
  bookmarks: readonly BookBookmark[],
  addEntry: (choose: () => void) => HTMLElement,
  pickPage: (link: BookPageLink, name?: string) => void,
): void {
  if (pasted) {
    fillPageRow(addEntry(() => pickPage(pasted)), book, pasted.page);
    return;
  }
  const page = typedPage(afterHash);
  if (page !== null) fillPageRow(addEntry(() => pickPage({ kind: 'book-page', book: book.id, page })), book, page);
  const matching = bookBookmarksMatching(book, bookmarks, afterHash);
  for (const bookmark of matching) {
    const link: BookPageLink = { kind: 'book-page', book: book.id, page: bookmark.page };
    fillBookBookmarkRow(addEntry(() => pickPage(link, bookmark.name || undefined)), book, bookmark);
  }
  if (page === null && matching.length === 0) results.createDiv({ cls: 'pin-empty-state', text: t('pin.search.pageHint') });
}

/** Top-level search entries for matching books and named bookmarks. */
export function bookSearchEntries(
  books: readonly BookAsset[],
  bookmarks: readonly BookBookmark[],
  needle: string,
  addEntry: (choose: () => void) => HTMLElement,
  showBookPages: (book: BookAsset) => void,
  pickPage: (link: BookPageLink, name?: string) => void,
): Array<{ name: string; add: () => void }> {
  return [
    ...booksMatching(books, needle).map((book) => ({ name: bookName(book), add: () => fillBookRow(addEntry(() => showBookPages(book)), book) })),
    ...bookmarksMatching(books, bookmarks, needle).map(({ book, bookmark }) => ({
      name: bookmark.name,
      add: () => fillBookmarkRow(addEntry(() => pickPage({ kind: 'book-page', book: book.id, page: bookmark.page }, bookmark.name)), book, bookmark),
    })),
  ];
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
