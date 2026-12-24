import { isRecord } from '../utils/guards';

/**
 * What a pin links beside a note (`NotePin.link`): a page of a book of the library. Scene files store it, so its
 * `kind` values are stored ids (`tests/unit/storedIds/scenes.test.ts`).
 */

/** The kinds of link a pin stores in `link`. */
export const PIN_LINK_KINDS = ['book-page'] as const;

/** A box on a page in PDF user space, as a book link's `rect` writes it: left, bottom, right, top. */
export type PageRect = [number, number, number, number];

/** A page of a book, and the box on it where the link names one, as the book reader's links name them. */
export interface BookPageLink {
  kind: 'book-page';
  /** The book's id, the SHA-256 of its PDF. */
  book: string;
  /** Counted from 1, as a link writes it (`page=12`). */
  page: number;
  rect?: PageRect;
}

export type PinLink = BookPageLink;

function rectOf(value: unknown): PageRect | null {
  if (!Array.isArray(value) || value.length !== 4 || !value.every((part) => typeof part === 'number' && Number.isFinite(part))) return null;
  const [left, bottom, right, top] = value as PageRect;
  return [Math.min(left, right), Math.min(bottom, top), Math.max(left, right), Math.max(bottom, top)];
}

/** A pin's `link` as a scene file holds it, checked; null where it is none this Atlas knows. */
export function readPinLink(value: unknown): PinLink | null {
  if (!isRecord(value) || value.kind !== 'book-page') return null;
  const { book, page } = value;
  if (typeof book !== 'string' || book === '' || typeof page !== 'number' || !Number.isInteger(page) || page < 1) return null;
  const rect = rectOf(value.rect);
  return { kind: 'book-page', book, page, ...(rect && { rect }) };
}

/** The link's part after `#`, as the book reader writes and reads it: `page=12`, with `&rect=…` for a box. */
export function bookPageSubpath(link: Pick<BookPageLink, 'page' | 'rect'>): string {
  return link.rect ? `page=${link.page}&rect=${link.rect.join(',')}` : `page=${link.page}`;
}

/** The page of `book` a link's subpath (with or without its `#`) names; null where it names none. */
export function bookPageOfSubpath(book: string, subpath: string): BookPageLink | null {
  const params = new URLSearchParams(subpath.startsWith('#') ? subpath.slice(1) : subpath);
  const page = Number(params.get('page'));
  const rect = rectOf(params.get('rect')?.split(',').map((part) => (part.trim() === '' ? Number.NaN : Number(part))));
  return readPinLink({ kind: 'book-page', book, page, ...(rect && { rect }) });
}

/** Whether two links name the same place. */
export function samePinLink(a: PinLink | undefined, b: PinLink | undefined): boolean {
  if (!a || !b) return a === b;
  return a.book === b.book && a.page === b.page && (a.rect?.join(',') ?? '') === (b.rect?.join(',') ?? '');
}

/** The book's page a pin links, read from what its file holds; null for a pin that links none. */
export function pinBookPage(pin: { readonly link?: unknown }): BookPageLink | null {
  return pin.link === undefined ? null : readPinLink(pin.link);
}
