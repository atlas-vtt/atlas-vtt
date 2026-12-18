import { useEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore } from 'react';
import type { App } from 'obsidian';
import type { BookProvider } from '../../../../api/apiTypes';
import { bookProvider } from '../../../../books/bookProvider';
import { BookStore } from '../../../../books/BookStore';
import type { BookAsset } from '../../../../books/bookTypes';
import { followCollections } from '../../../../books/libraryBooks';
import { runInBackground } from '../../../../utils/backgroundTask';
import type { AnyAsset, CollectionOption } from '../types';
import { bookCard, coverUrl } from '../utils/bookCards';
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
const followNothing = (): (() => void) => () => undefined;
const noBooks = (): readonly BookAsset[] => NO_BOOKS;

/**
 * The books of `collection` as asset cards: followed in the library's store and redrawn when their provider says
 * their statuses changed or a cover's shape was read, each card kept as the same object while it shows the same.
 * The books file is read whenever the Books tab is shown (`tabShown`) and on `retry`, so a reading that failed in passing
 * is made again there; one that keeps failing is made once more each time.
 * When the collections change (renamed, deleted), every book is placed in its collection again and its provider told.
 * Without a provider nothing of this runs: the books are not read and no card is made.
 */
export function useBookCards(app: App, collection: string, collections: readonly CollectionOption[], tabShown: boolean): BookCards {
  const provider = useBookProvider();
  const store = provider ? BookStore.forApp(app) : null;
  const books = useSyncExternalStore(store?.subscribe ?? followNothing, store?.getSnapshot ?? noBooks);
  const changes = useProviderChanges(provider);
  const previous = useRef<AnyAsset[]>([]);
  const [reading, readAgain] = useReducer((count: number) => count + 1, 0);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!store || !tabShown) return;
    let current = true;
    store.load().catch((error: unknown) => {
      console.error('[Atlas] Reading the books failed:', error);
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
    if (provider && collectionsKey) runInBackground(followCollections(app), 'Placing books in their collections');
  }, [app, provider, collectionsKey]);

  const shown = useMemo(
    () => (provider ? books.filter((book) => book.collection === collection && book.provider === provider.id) : NO_BOOKS),
    [books, collection, provider],
  );
  const urls = useMemo(() => shown.map((book) => coverUrl(app, book)), [app, shown]);
  const shapesRead = useCoverShapes(urls);

  const cards = useMemo((): AnyAsset[] => {
    const covers = urls.map((url) => coverShapes.get(url) ?? DEFAULT_COVER);
    const shelf = covers.reduce((tallest, cover) => Math.max(tallest, heightShare(cover)), 0);
    const next = shown.map((book, index) => bookCard(app, book, provider ? provider.status(book.id) : null, { cover: covers[index] ?? DEFAULT_COVER, shelf }));
    previous.current = reconcileAssets(previous.current, next);
    return previous.current;
  }, [app, shown, urls, provider, changes, shapesRead]);

  const loaded = store?.isLoaded() ?? false;
  return { cards, loaded, failed: store !== null && !loaded && failed, retry: readAgain };
}
