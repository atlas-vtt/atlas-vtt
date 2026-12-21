import { useEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore } from 'react';
import type { App } from 'obsidian';
import type { BookProvider, PendingBook } from '../../../../api/apiTypes';
import { bookProvider } from '../../../../books/bookProvider';
import { BookStore } from '../../../../books/BookStore';
import type { BookAsset } from '../../../../books/bookTypes';
import { followCollectionsLater } from '../../../../books/libraryBooks';
import type { AnyAsset, CollectionOption, Folder } from '../types';
import { addingCard, addingCardId, aspectShape, awaitsItsAdd, bookCard, coverUrl } from '../utils/bookCards';
import { DEFAULT_COVER, heightShare } from '../utils/coverFormats';
import { coverShapes, useCoverShapes } from './useCoverShapes';
import { reconcileAssets } from '../utils/assetReconcile';

export interface BookCards {
  /** The collection's books of the registered provider, as cards; none without a provider. */
  cards: AnyAsset[];
  /** The books file has been read. */
  loaded: boolean;
  /** The books file could not be reached at the last reading. */
  failed: boolean;
  /** Reads the books file again where it is not read yet, once the Books tab is shown. */
  retry: () => void;
}

/** The provider registered now, followed. */
export function useBookProvider(): BookProvider | null {
  return useSyncExternalStore(bookProvider.subscribe, bookProvider.get);
}

/** A number that moves on whenever the provider says its books' statuses or menus changed. */
function useProviderChanges(provider: BookProvider | null): number {
  const [changes, changed] = useReducer((count: number) => count + 1, 0);
  useEffect(() => (provider ? provider.subscribe(changed) : undefined), [provider]);
  return changes;
}

const NO_BOOKS: readonly BookAsset[] = [];
const NO_PENDING: readonly PendingBook[] = [];
const followNothing = (): (() => void) => () => undefined;
const noBooks = (): readonly BookAsset[] => NO_BOOKS;

/** The books in `store`, followed; none without a store. */
export function useStoredBooks(store: BookStore | null): readonly BookAsset[] {
  return useSyncExternalStore(store?.subscribe ?? followNothing, store?.getSnapshot ?? noBooks);
}

/** Logs a reading of the books file that failed. */
export const booksUnread = (error: unknown): void => console.error('[Atlas] Reading the books failed:', error);

/**
 * The books of `collection` as asset cards: followed in the library's store and redrawn when their provider says
 * their statuses changed or a cover's shape was read, each card kept as the same object while it shows the same.
 * The books the provider is adding to the collection come first, each until the provider lists it no more; the book
 * an add names is not shown meanwhile (nor one handed in before its add names it, `awaitsItsAdd`), and then keeps the
 * add's cell, so its cover fades in where the add stood.
 * The books file is read whenever the Books tab is shown (`tabShown`) and on `retry`, so a reading that failed in passing
 * is made again there; one that keeps failing is made once more each time.
 * When the collections change (renamed, deleted), every book is placed in its collection again and its provider told.
 * Without a provider nothing of this runs: the books are not read and no card is made.
 */
export function useBookCards(app: App, collection: string, collections: readonly CollectionOption[], tabShown: boolean, folders?: readonly Folder[]): BookCards {
  const provider = useBookProvider();
  const store = provider ? BookStore.forApp(app) : null;
  const books = useStoredBooks(store);
  const changes = useProviderChanges(provider);
  const previous = useRef<AnyAsset[]>([]);
  const [reading, readAgain] = useReducer((count: number) => count + 1, 0);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!store || !tabShown) return;
    let current = true;
    store.load().catch((error: unknown) => {
      booksUnread(error);
      if (current) setFailed(true);
    });
    // Cleared as the tab is left or read again, so the next reading never shows the last one's failure.
    return () => {
      current = false;
      setFailed(false);
    };
  }, [store, tabShown, reading]);

  const collectionsKey = collections.map((each) => `${each.id}\n${each.uid}`).join('\n');
  useEffect(() => {
    if (provider && collectionsKey) followCollectionsLater(app);
  }, [app, provider, collectionsKey]);

  const pending = useMemo(() => provider?.pending?.() ?? NO_PENDING, [provider, changes]);
  // Kept while the manager is mounted: a book keeps the cell of the add that brought it after the add is no longer listed.
  const addCells = useRef(new Map<string, string>());
  const unnamedSince = useRef(new Map<string, number>());
  const shown = useMemo(() => {
    if (!provider) return NO_BOOKS;
    const adding = new Set<string>();
    const unnamed = unnamedSince.current;
    for (const key of unnamed.keys()) if (!pending.some((add) => add.key === key && !add.bookId)) unnamed.delete(key);
    for (const add of pending) {
      if (!add.bookId) {
        if (add.progress !== null && !unnamed.has(add.key)) unnamed.set(add.key, Date.now());
        continue;
      }
      adding.add(add.bookId);
      addCells.current.set(add.bookId, addingCardId(add.key));
    }
    return books.filter((book) => book.collection === collection && book.provider === provider.id && !adding.has(book.id) && !awaitsItsAdd(book, pending, unnamed));
  }, [books, collection, provider, pending]);
  const urls = useMemo(() => shown.map((book) => coverUrl(app, book)), [app, shown]);
  // A cover whose shape its provider gave stands in it from the first frame; the others take theirs from their picture.
  const unshaped = useMemo(() => urls.filter((_, index) => shown[index]?.aspect === null), [urls, shown]);
  const shapesRead = useCoverShapes(unshaped);

  const foldersKey = folders ? folders.map((folder) => folder.id).join('\n') : '';
  const cards = useMemo((): AnyAsset[] => {
    const covers = shown.map((book, index) => aspectShape(book.aspect) ?? coverShapes.get(urls[index] ?? '') ?? DEFAULT_COVER);
    const adds = pending.filter((add) => add.collectionId === collection);
    // An add stands in the shape its provider gives, or its book has, else in the shape every cover has until its picture is read.
    const addCovers = adds.map((add) => aspectShape(add.aspect) ?? aspectShape(books.find((book) => book.id === add.bookId)?.aspect) ?? DEFAULT_COVER);
    const shelf = [...covers, ...addCovers].reduce((tallest, cover) => Math.max(tallest, heightShare(cover)), 0);
    const next = shown.map((book, index): AnyAsset => {
      const card = bookCard(app, book, provider ? provider.status(book.id) : null, { cover: covers[index] ?? DEFAULT_COVER, shelf });
      const cellKey = addCells.current.get(book.id);
      return cellKey ? { ...card, cellKey } : card;
    });
    next.unshift(...adds.map((add, index) => addingCard(add, index, adds.length, { cover: addCovers[index] ?? DEFAULT_COVER, shelf })));
    previous.current = reconcileAssets(previous.current, next);
    return previous.current;
  }, [app, books, shown, urls, provider, changes, shapesRead, pending, collection, foldersKey]);

  // Without a provider there is nothing to read: the tab shows its module's offer at once.
  const loaded = store?.isLoaded() ?? true;
  return { cards, loaded, failed: store !== null && !loaded && failed, retry: readAgain };
}
