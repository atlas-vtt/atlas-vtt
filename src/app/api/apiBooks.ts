import type { App, TFile } from 'obsidian';
import { BookStore } from '../books/BookStore';
import { bookProvider } from '../books/bookProvider';
import { bookName, type BookInput } from '../books/bookTypes';
import { followCollections, takeBook } from '../books/libraryBooks';
import { removeBooks } from '../books/bookEdits';
import { runInBackground } from '../utils/backgroundTask';
import { stillRunning, untilUnloaded, type Running } from './apiRunning';
import { isRecord } from '../utils/guards';
import type { BookMenuItem, BookProvider, BookRect, BookStatus, BookSummary, PendingBook, Remove } from './apiTypes';

const nothing: Remove = () => undefined;

const CALLS = ['open', 'add', 'drop', 'status', 'subscribe', 'forget', 'collectionChanged'] as const;

/** Runs another plugin's code so that its failure stays its own: a throw is logged and `fallback` answered. */
function guarded<T>(what: string, run: () => T, fallback: T): T {
  try {
    return run();
  } catch (error) {
    console.error(`[Atlas] The book provider's ${what} failed`, error);
    return fallback;
  }
}

/** What another plugin's call answered, settled: a promise it rejected is logged, never left unhandled. */
async function settled(what: string, answer: unknown): Promise<void> {
  try {
    await answer;
  } catch (error) {
    console.error(`[Atlas] The book provider's ${what} failed`, error);
  }
}

/** A status as the provider answers it, checked; null when it is none. */
function statusOf(value: unknown): BookStatus | null {
  if (!isRecord(value) || typeof value.line !== 'string') return null;
  return { line: value.line, progress: shareOf(value.progress), ...(value.unopened === true && { unopened: true }) };
}

/** A share from 0 to 1 as a provider answers it; null for none. */
function shareOf(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : null;
}

const nonEmpty = (value: unknown): value is string => typeof value === 'string' && value !== '';

/** A cover's width over its height as a provider answers it; null for none. */
function aspectOf(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
}

/** A book being added as the provider answers it, checked; null when it is none. */
function pendingOf(value: unknown): PendingBook | null {
  if (!isRecord(value) || !nonEmpty(value.key) || typeof value.name !== 'string' || value.name.trim() === '' || !nonEmpty(value.collectionId)) return null;
  const aspect = aspectOf(value.aspect);
  return { key: value.key, name: value.name.trim(), collectionId: value.collectionId, progress: shareOf(value.progress), bookId: nonEmpty(value.bookId) ? value.bookId : null, ...(aspect !== null && { aspect }) };
}

/** A menu row as the provider answers it, its run bound to it and guarded; null when it is none. */
function menuItemOf(value: unknown): BookMenuItem | null {
  if (!isRecord(value) || typeof value.title !== 'string' || value.title === '' || typeof value.icon !== 'string') return null;
  const { run } = value;
  if (typeof run !== 'function') return null;
  return { title: value.title, icon: value.icon, run: () => { void settled('menu row', guarded('menu row', (): unknown => Reflect.apply(run, value, []), undefined)); } };
}

/**
 * A provider as another plugin hands it in: its calls bound to it, its answers checked, and every call guarded, so
 * neither a throw nor a rejected promise of its code reaches Atlas; null when it is not one.
 */
function readProvider(value: unknown): BookProvider | null {
  if (!isRecord(value)) return null;
  const { id } = value;
  if (typeof id !== 'string' || id === '' || CALLS.some((name) => typeof value[name] !== 'function')) return null;
  const call = (name: string, ...args: unknown[]): unknown => guarded(name, (): unknown => Reflect.apply(value[name] as () => unknown, value, args), undefined);
  const tell = (name: string, ...args: unknown[]): void => { void settled(name, call(name, ...args)); };
  return Object.freeze({
    id,
    // A provider that takes no box is called as it always was.
    open: (bookId: string, from?: BookRect) => (from ? tell('open', bookId, from) : tell('open', bookId)),
    add: (collectionId: string) => tell('add', collectionId),
    drop: (file: File | TFile, collectionId: string) => tell('drop', file, collectionId),
    status: (bookId: string) => guarded('status', () => statusOf(call('status', bookId)), null),
    subscribe: (listener: () => void): Remove => {
      const unsubscribe = call('subscribe', listener);
      return typeof unsubscribe === 'function' ? () => { guarded('unsubscribe', (): unknown => Reflect.apply(unsubscribe, undefined, []), undefined); } : nothing;
    },
    forget: (bookId: string) => settled('forget', call('forget', bookId)),
    collectionChanged: (bookId: string, collectionId: string, by: 'user' | 'atlas') => tell('collectionChanged', bookId, collectionId, by),
    ...(typeof value.menu === 'function' && {
      menu: (bookId: string): readonly BookMenuItem[] => guarded('menu', () => {
        const items = call('menu', bookId);
        return Array.isArray(items) ? items.flatMap((item: unknown) => menuItemOf(item) ?? []) : [];
      }, []),
    }),
    ...(typeof value.show === 'function' && {
      show: (bookId: string, host: HTMLElement): Remove => {
        const remove = call('show', bookId, host);
        return typeof remove === 'function' ? () => { guarded('show\'s remover', (): unknown => Reflect.apply(remove, undefined, []), undefined); } : nothing;
      },
    }),
    ...(typeof value.pending === 'function' && {
      pending: (): readonly PendingBook[] => guarded('pending', () => {
        const books = call('pending');
        return Array.isArray(books) ? books.flatMap((book: unknown) => pendingOf(book) ?? []) : [];
      }, []),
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

const aspectOrNull = (value: unknown): number | null => {
  if (value === null) return null;
  const aspect = aspectOf(value);
  if (aspect === null) throw new Error('Atlas books.upsert: aspect is no width over height.');
  return aspect;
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
    aspect: value.aspect === undefined ? undefined : aspectOrNull(value.aspect),
  };
}

/** `books.setProvider`: the provider is registered, and hears at once of books whose collection moved while it was away. */
export function setBookProvider(app: App, running: Running, value: BookProvider): Remove {
  const provider = readProvider(value);
  if (!provider) return nothing;
  const remove = bookProvider.set(provider);
  runInBackground(untilUnloaded(followCollections(app, running)), 'Placing books in their collections');
  return remove;
}

/** `books.upsert`, for the provider registered now. */
export async function upsertBook(app: App, running: Running, value: unknown): Promise<void> {
  const provider = bookProvider.get();
  if (!provider) throw new Error('Atlas books.upsert: no book provider is registered.');
  await takeBook(app, provider, readBook(value), running);
}

/** `books.remove`, of the provider registered now: its own books only. */
export async function removeBook(app: App, running: Running, id: unknown): Promise<void> {
  const provider = bookProvider.get();
  if (!provider) throw new Error('Atlas books.remove: no book provider is registered.');
  if (typeof id !== 'string') return;
  await stillRunning(running, BookStore.forApp(app).edit((books) => removeBooks(books, books.get(id)?.provider === provider.id ? [id] : [])));
}

/** `books.list`: the library's books, once their file has been read. */
export async function bookSummaries(app: App, running: Running): Promise<readonly BookSummary[]> {
  const store = BookStore.forApp(app);
  await stillRunning(running, store.load());
  return Object.freeze(store.getSnapshot().map((book) => Object.freeze({
    id: book.id,
    name: bookName(book),
    collectionId: book.collection,
    tags: Object.freeze([...book.tags]),
    coverPath: book.coverPath,
    pdfPath: book.pdfPath,
    aspect: book.aspect,
    provider: book.provider,
  })));
}
