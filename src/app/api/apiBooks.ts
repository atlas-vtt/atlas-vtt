import type { App, TFile } from 'obsidian';
import { BookStore } from '../books/BookStore';
import { bookProvider } from '../books/bookProvider';
import { bookName, type BookInput } from '../books/bookTypes';
import { followCollections, takeBook } from '../books/libraryBooks';
import { removeBooks } from '../books/bookEdits';
import { runInBackground } from '../utils/backgroundTask';
import { isRecord } from '../utils/guards';
import type { BookMenuItem, BookProvider, BookStatus, BookSummary, Remove } from './apiTypes';

const nothing: Remove = () => undefined;

const CALLS = ['open', 'add', 'drop', 'status', 'subscribe', 'forget', 'collectionChanged'] as const;

/** `owner[name]` called on `owner`; undefined where it is no function. */
function callOn(owner: object, name: string, args: unknown[]): unknown {
  const method: unknown = Reflect.get(owner, name);
  return typeof method === 'function' ? Reflect.apply(method, owner, args) : undefined;
}

/** A status as the provider answers it, checked; null when it is none. */
function statusOf(value: unknown): BookStatus | null {
  if (!isRecord(value) || typeof value.line !== 'string') return null;
  const { progress } = value;
  return { line: value.line, progress: typeof progress === 'number' && Number.isFinite(progress) ? Math.min(1, Math.max(0, progress)) : null };
}

/** A menu row as the provider answers it, its run bound to it; null when it is none. */
function menuItemOf(value: unknown): BookMenuItem | null {
  if (!isRecord(value) || typeof value.title !== 'string' || value.title === '' || typeof value.icon !== 'string' || typeof value.run !== 'function') return null;
  return { title: value.title, icon: value.icon, run: () => { callOn(value, 'run', []); } };
}

/** A provider as another plugin hands it in: its calls bound to it, its answers checked; null when it is not one. */
function readProvider(value: unknown): BookProvider | null {
  if (!isRecord(value)) return null;
  const { id } = value;
  if (typeof id !== 'string' || id === '' || CALLS.some((name) => typeof value[name] !== 'function')) return null;
  const call = (name: string, ...args: unknown[]): unknown => callOn(value, name, args);
  return Object.freeze({
    id,
    open: (bookId: string) => { call('open', bookId); },
    add: (collectionId: string) => { call('add', collectionId); },
    drop: (file: File | TFile, collectionId: string) => { call('drop', file, collectionId); },
    status: (bookId: string) => statusOf(call('status', bookId)),
    subscribe: (listener: () => void): Remove => {
      const unsubscribe = call('subscribe', listener);
      return typeof unsubscribe === 'function' ? () => { Reflect.apply(unsubscribe, undefined, []); } : nothing;
    },
    forget: async (bookId: string) => { await call('forget', bookId); },
    collectionChanged: (bookId: string, collectionId: string) => { call('collectionChanged', bookId, collectionId); },
    ...(typeof value.menu === 'function' && {
      menu: (bookId: string): readonly BookMenuItem[] => {
        const items = call('menu', bookId);
        return Array.isArray(items) ? items.flatMap((item: unknown) => menuItemOf(item) ?? []) : [];
      },
    }),
  });
}

const pathOrNull = (call: string, name: string, value: unknown): string | null => {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'string') throw new Error(`Atlas books.${call}: ${name} is no path.`);
  return value;
};

const timeOrNull = (value: unknown): number | null => {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) throw new Error('Atlas books.upsert: workedAt is no time.');
  return value;
};

/** A book as Atlas takes it in; throws, with what is wrong, for input that is no book. */
function readBook(value: unknown): BookInput {
  if (!isRecord(value)) throw new Error('Atlas books.upsert: the book is no object.');
  const { id, name, collectionId } = value;
  if (typeof id !== 'string' || id === '') throw new Error('Atlas books.upsert: the book has no id.');
  if (typeof name !== 'string' || name.trim() === '') throw new Error('Atlas books.upsert: the book has no name.');
  if (collectionId !== null && (typeof collectionId !== 'string' || collectionId === '')) throw new Error('Atlas books.upsert: collectionId names no collection.');
  return {
    id,
    name: name.trim(),
    collectionId,
    coverPath: pathOrNull('upsert', 'coverPath', value.coverPath),
    pdfPath: pathOrNull('upsert', 'pdfPath', value.pdfPath),
    workedAt: timeOrNull(value.workedAt),
  };
}

/** `books.setProvider`: the provider is registered, and hears at once of books whose collection moved while it was away. */
export function setBookProvider(app: App, value: BookProvider): Remove {
  const provider = readProvider(value);
  if (!provider) return nothing;
  const remove = bookProvider.set(provider);
  runInBackground(followCollections(app), 'Placing books in their collections');
  return remove;
}

/** `books.upsert`, for the provider registered now. */
export async function upsertBook(app: App, value: unknown): Promise<void> {
  const provider = bookProvider.get();
  if (!provider) throw new Error('Atlas books.upsert: no book provider is registered.');
  await takeBook(app, provider, readBook(value));
}

/** `books.remove`, of the provider registered now: its own books only. */
export async function removeBook(app: App, id: unknown): Promise<void> {
  const provider = bookProvider.get();
  if (!provider) throw new Error('Atlas books.remove: no book provider is registered.');
  if (typeof id !== 'string') return;
  await BookStore.forApp(app).edit((books) => removeBooks(books, books.get(id)?.provider === provider.id ? [id] : []));
}

/** `books.list`: the library's books, once their file has been read. */
export async function bookSummaries(app: App): Promise<readonly BookSummary[]> {
  const store = BookStore.forApp(app);
  await store.load();
  return Object.freeze(store.getSnapshot().map((book) => Object.freeze({
    id: book.id,
    name: bookName(book),
    collectionId: book.collection,
    tags: Object.freeze([...book.tags]),
    coverPath: book.coverPath,
    pdfPath: book.pdfPath,
    provider: book.provider,
  })));
}
