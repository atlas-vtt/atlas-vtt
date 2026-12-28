import type { StoredBook, StoredItem } from '../../online/gm/book/bookStore';
import { MAX_PURSE_ROWS, OLD_MAX_PURSE_ROWS, parsePurse, type BookNote, type BookPin, type PurseRow, type TakenWrites } from '../../online/protocol/index';
import { isRecord } from '../../utils/guards';

/**
 * What a book holds since Atlas 0.25, kept in the books file under a key of its own beside the
 * books: where notes are filed, what is shared, which items players wrote, the currencies of a purse
 * past the most an older Atlas reads, and the last writes of the player's devices. An Atlas before 0.25 writes a book it changes without whatever it does not know in it, and leaves
 * every other key of the file as it is. So a table that is hosted once on an older device costs no
 * player their folders, and no write that comes again is done a second time.
 */
export interface BesideBook {
  readonly items?: Readonly<Record<string, Pick<StoredItem, 'by'>>>;
  readonly notes?: Readonly<Record<string, Pick<BookNote, 'folder' | 'place' | 'shared'>>>;
  readonly pins?: Readonly<Record<string, Pick<BookPin, 'shared'>>>;
  readonly purse?: readonly PurseRow[];
  readonly taken?: TakenWrites;
}

/** What is set of `values`, by id; undefined where nothing is of any. */
function setById<T extends object>(entries: readonly (readonly [id: string, values: T])[]): Record<string, T> | undefined {
  const set = entries.map(([id, values]) => [id, Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined))] as const).filter(([, values]) => Object.keys(values).length > 0);
  return set.length > 0 ? Object.fromEntries(set) as Record<string, T> : undefined;
}

/** A book in its two parts: as every Atlas knows it, and what stands beside it; undefined for nothing. */
export function splitBook({ taken, ...book }: StoredBook): { readonly book: StoredBook; readonly beside: BesideBook | undefined } {
  const items = setById(book.items.map(({ id, by }) => [id, { by }]));
  const notes = setById(book.notes.map(({ id, folder, place, shared }) => [id, { folder, place, shared }]));
  const pins = setById(book.pins.map(({ id, shared }) => [id, { shared }]));
  const purse = book.purse.slice(OLD_MAX_PURSE_ROWS);
  const beside = { ...(items && { items }), ...(notes && { notes }), ...(pins && { pins }), ...(purse.length > 0 && { purse }), ...(taken !== undefined && taken.length > 0 && { taken }) };
  return {
    book: {
      ...book,
      items: book.items.map(({ by: _by, ...item }) => item),
      notes: book.notes.map(({ folder: _folder, place: _place, shared: _shared, ...note }) => note),
      pins: book.pins.map(({ shared: _shared, ...pin }) => pin),
      purse: book.purse.slice(0, OLD_MAX_PURSE_ROWS),
    },
    beside: Object.keys(beside).length > 0 ? beside as BesideBook : undefined,
  };
}

/** The entries of a list as stored, each with what stands beside it under its id. */
const withValues = (list: unknown, beside: unknown): unknown =>
  (Array.isArray(list) && isRecord(beside) ? list.map((entry: unknown) => (isRecord(entry) && typeof entry.id === 'string' && Object.hasOwn(beside, entry.id) ? { ...(beside[entry.id] as object), ...entry } : entry)) : list);

/** The purse as stored with the currencies that stand beside it after its own. */
const withCurrencies = (purse: unknown, beside: unknown): unknown => {
  const more = parsePurse(beside);
  return more === null ? purse : [...(parsePurse(purse) ?? []), ...more].slice(0, MAX_PURSE_ROWS);
};

/** The two parts as stored, as one book for `readStoredBook`. What stands beside a note that is gone is passed over, and what stands in the book itself counts. */
export function joinBook(book: unknown, beside: unknown): unknown {
  if (!isRecord(beside)) return book;
  const held = isRecord(book) ? book : {};
  return { ...(beside.taken !== undefined && { taken: beside.taken }), ...held, items: withValues(held.items, beside.items), notes: withValues(held.notes, beside.notes), pins: withValues(held.pins, beside.pins), purse: withCurrencies(held.purse, beside.purse) };
}
