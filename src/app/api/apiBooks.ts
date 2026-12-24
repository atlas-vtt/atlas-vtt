import type { App, TFile } from 'obsidian';
import { BookStore } from '../books/BookStore';
import { bookProvider } from '../books/bookProvider';
import { bookName, type BookInput } from '../books/bookTypes';
import { followCollectionsLater, takeBook } from '../books/libraryBooks';
import { removeBooks } from '../books/bookEdits';
import { currentProviderId } from '../books/bookProviderIds';
import { stillRunning, type Running } from './apiRunning';
import { isFiniteNumber, isRecord } from '../utils/guards';
import { apiError } from './apiError';
import type { BookBookmark, BookMenuItem, BookProvider, BookRect, BookStatus, BookSummary, PageShown, PendingBook, Remove, StashPageRequest } from './apiTypes';

const nothing: Remove = () => undefined;
const NO_PROVIDER = 'no book provider is registered.';

const UPSERT = 'books.upsert';

const CALLS = ['open', 'add', 'drop', 'status', 'subscribe', 'forget', 'collectionChanged'] as const;

const failed = (what: string, error: unknown): void => console.error(`[Atlas] The book provider's ${what} failed`, error);

/** Runs another plugin's code so that its failure stays its own: a throw is logged and `fallback` answered. */
function guarded<T>(what: string, run: () => T, fallback: T): T {
  try {
    return run();
  } catch (error) {
    failed(what, error);
    return fallback;
  }
}

/** What another plugin's call answered, settled: a promise it rejected is logged, never left unhandled. */
async function settled(what: string, answer: unknown): Promise<void> {
  try {
    await answer;
  } catch (error) {
    failed(what, error);
  }
}

/** The provider's remover, guarded; nothing where it answered none. */
const removerOf = (what: string, remove: unknown): Remove => (typeof remove === 'function' ? () => { guarded(what, (): unknown => Reflect.apply(remove, undefined, []), undefined); } : nothing);

/** A status as the provider answers it, checked; null when it is none. */
function statusOf(value: unknown): BookStatus | null {
  if (!isRecord(value) || typeof value.line !== 'string') return null;
  return { line: value.line, progress: shareOf(value.progress), ...(value.unopened === true && { unopened: true }) };
}

/** A share from 0 to 1 as a provider answers it; null for none. */
function shareOf(value: unknown): number | null {
  return isFiniteNumber(value) ? Math.min(1, Math.max(0, value)) : null;
}

const nonEmpty = (value: unknown): value is string => typeof value === 'string' && value !== '';

/** A cover's width over its height as a provider answers it; null for none. */
function aspectOf(value: unknown): number | null {
  return isFiniteNumber(value) && value > 0 ? value : null;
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

/** A bookmarked page as the provider answers it, checked; null when it is none. */
function bookmarkOf(value: unknown): BookBookmark | null {
  if (!isRecord(value) || !nonEmpty(value.bookId) || typeof value.page !== 'number' || !Number.isInteger(value.page) || value.page < 1 || typeof value.name !== 'string') return null;
  return { bookId: value.bookId, page: value.page, name: value.name.trim() };
}

/** What a page shown tells Atlas, each call once at most and after `failed` or `stop` none: a provider may call anything at any time. */
function pageShownOnce(shown: PageShown): { readonly shown: PageShown; readonly stop: () => void } {
  let over = false;
  let drawn = false;
  return {
    stop: () => { over = true; },
    shown: {
      sized: (aspect) => {
        const ratio = aspectOf(aspect);
        if (!over && ratio !== null) shown.sized(ratio);
      },
      drawn: () => {
        if (over || drawn) return;
        drawn = true;
        shown.drawn();
      },
      failed: () => {
        if (over) return;
        over = true;
        shown.failed();
      },
    },
  };
}

/** `showPage` of a provider, its remover one-shot and muting late callbacks, and its throw guarded: a throw says the page cannot be shown. */
function pageShower(provider: Record<string, unknown>): NonNullable<BookProvider['showPage']> {
  return (bookId, subpath, host, shown) => {
    const { shown: told, stop } = pageShownOnce(shown);
    try {
      const remove = removerOf('showPage\'s remover', Reflect.apply(provider.showPage as () => unknown, provider, [bookId, subpath, host, told]));
      let removed = false;
      return () => {
        if (removed) return;
        removed = true;
        stop();
        remove();
      };
    } catch (error) {
      failed('showPage', error);
      told.failed();
      return nothing;
    }
  };
}

/** `stashPage` of a provider, its callbacks once at most, its remover one-shot, and a throw or non-function restores the preview via `onShow`. */
function pageStasher(provider: Record<string, unknown>): NonNullable<BookProvider['stashPage']> {
  return (request) => {
    let done = false;
    const once = (fn: () => void): (() => void) => () => { if (!done) { done = true; fn(); } };
    const safeRequest: StashPageRequest = {
      bookId: request.bookId, label: request.label, thumbnail: request.thumbnail ?? null,
      ...(request.from && { from: request.from }),
      ...(request.corner !== undefined && { corner: request.corner }),
      ...(request.target && { target: request.target }),
      onShow: once(request.onShow), onClose: once(request.onClose),
    };
    let raw: unknown;
    try { raw = Reflect.apply(provider.stashPage as () => unknown, provider, [safeRequest]); } catch (error) {
      failed('stashPage', error);
      safeRequest.onShow();
      return nothing;
    }
    if (typeof raw !== 'function') { safeRequest.onShow(); return nothing; }
    const remove = removerOf('stashPage\'s remover', raw);
    let removed = false;
    return () => { if (!removed) { removed = true; done = true; remove(); } };
  };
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
    id: currentProviderId(id),
    // A provider that takes no box is called as it always was.
    open: (bookId: string, from?: BookRect) => (from ? tell('open', bookId, from) : tell('open', bookId)),
    add: (collectionId: string) => tell('add', collectionId),
    drop: (file: File | TFile, collectionId: string) => tell('drop', file, collectionId),
    status: (bookId: string) => guarded('status', () => statusOf(call('status', bookId)), null),
    subscribe: (listener: () => void): Remove => removerOf('unsubscribe', call('subscribe', listener)),
    forget: (bookId: string) => settled('forget', call('forget', bookId)),
    collectionChanged: (bookId: string, collectionId: string, by: 'user' | 'atlas') => tell('collectionChanged', bookId, collectionId, by),
    ...(typeof value.menu === 'function' && {
      menu: (bookId: string): readonly BookMenuItem[] => guarded('menu', () => {
        const items = call('menu', bookId);
        return Array.isArray(items) ? items.flatMap((item: unknown) => menuItemOf(item) ?? []) : [];
      }, []),
    }),
    ...(typeof value.openAt === 'function' && {
      openAt: (bookId: string, subpath: string) => tell('openAt', bookId, subpath),
    }),
    ...(typeof value.showPage === 'function' && { showPage: pageShower(value) }),
    ...(typeof value.stashPage === 'function' && { stashPage: pageStasher(value) }),
    ...(typeof value.show === 'function' && {
      show: (bookId: string, host: HTMLElement): Remove => removerOf('show\'s remover', call('show', bookId, host)),
    }),
    ...(typeof value.search === 'function' && {
      search: (query: string, collectionId: string, host: HTMLElement): Remove => removerOf('search\'s remover', call('search', query, collectionId, host)),
    }),
    ...(typeof value.pending === 'function' && {
      pending: (): readonly PendingBook[] => guarded('pending', () => {
        const books = call('pending');
        return Array.isArray(books) ? books.flatMap((book: unknown) => pendingOf(book) ?? []) : [];
      }, []),
    }),
    bookmarks: async (): Promise<readonly BookBookmark[]> => {
      if (typeof value.bookmarks !== 'function') return [];
      try {
        const items: unknown = await Reflect.apply(value.bookmarks as () => unknown, value, []);
        return Array.isArray(items) ? items.flatMap((item: unknown) => bookmarkOf(item) ?? []) : [];
      } catch (error) {
        failed('bookmarks', error);
        return [];
      }
    },
  });
}

const pathOrNull = (name: string, value: unknown): string | null => {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'string') throw apiError(UPSERT, `${name} is no path.`);
  return value;
};

const timeOrNull = (value: unknown): number | null => {
  if (value === null || value === undefined) return null;
  if (!isFiniteNumber(value) || value < 0) throw apiError(UPSERT, 'workedAt is no time.');
  return value;
};

const aspectOrNull = (value: unknown): number | null => {
  if (value === null) return null;
  const aspect = aspectOf(value);
  if (aspect === null) throw apiError(UPSERT, 'aspect is no width over height.');
  return aspect;
};

/** A book as Atlas takes it in; throws, with what is wrong, for input that is no book. */
function readBook(value: unknown): BookInput {
  if (!isRecord(value)) throw apiError(UPSERT, 'the book is no object.');
  const { id, name, collectionId } = value;
  if (typeof id !== 'string' || id === '') throw apiError(UPSERT, 'the book has no id.');
  if (typeof name !== 'string' || name.trim() === '') throw apiError(UPSERT, 'the book has no name.');
  if (collectionId !== null && (typeof collectionId !== 'string' || collectionId === '')) throw apiError(UPSERT, 'collectionId names no collection.');
  return {
    id,
    name: name.trim(),
    collectionId,
    coverPath: pathOrNull('coverPath', value.coverPath),
    pdfPath: pathOrNull('pdfPath', value.pdfPath),
    workedAt: timeOrNull(value.workedAt),
    aspect: value.aspect === undefined ? undefined : aspectOrNull(value.aspect),
  };
}

/** `books.setProvider`: the provider is registered, and hears at once of books whose collection moved while it was away. */
export function setBookProvider(app: App, running: Running, value: BookProvider): Remove {
  const provider = readProvider(value);
  if (!provider) return nothing;
  const remove = bookProvider.set(provider);
  followCollectionsLater(app, running);
  return remove;
}

/** `books.upsert`, for the provider registered now. */
export async function upsertBook(app: App, running: Running, value: unknown): Promise<void> {
  const provider = bookProvider.get();
  if (!provider) throw apiError(UPSERT, NO_PROVIDER);
  await takeBook(app, provider, readBook(value), running);
}

/** `books.remove`, of the provider registered now: its own books only. */
export async function removeBook(app: App, running: Running, id: unknown): Promise<void> {
  const provider = bookProvider.get();
  if (!provider) throw apiError('books.remove', NO_PROVIDER);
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
