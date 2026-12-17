import { useEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore } from 'react';
import type { App } from 'obsidian';
import type { BookProvider } from '../../../../api/apiTypes';
import { bookProvider, providerCalls } from '../../../../books/bookProvider';
import { BookStore } from '../../../../books/BookStore';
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
}

/** The provider registered now, followed. */
export function useBookProvider(): BookProvider | null {
  return useSyncExternalStore(bookProvider.subscribe, bookProvider.get);
}

/** A number that moves on whenever the provider says its books' statuses or menus changed. */
function useProviderChanges(provider: BookProvider | null): number {
  const [changes, changed] = useReducer((count: number) => count + 1, 0);
  useEffect(() => (provider ? providerCalls.subscribe(provider, changed) : undefined), [provider]);
  return changes;
}

/**
 * The books of `collection` as asset cards: followed in the library's store and redrawn when their provider says
 * their statuses changed or a cover's shape was read, each card kept as the same object while it shows the same.
 * When the collections change (renamed, deleted), every book is placed in its collection again and its provider told.
 */
export function useBookCards(app: App, collection: string, collections: readonly CollectionOption[]): BookCards {
  const store = BookStore.forApp(app);
  const books = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const provider = useBookProvider();
  const changes = useProviderChanges(provider);
  const [loaded, setLoaded] = useState(false);
  const previous = useRef<AnyAsset[]>([]);

  useEffect(() => {
    let live = true;
    runInBackground(store.load().then(() => { if (live) setLoaded(true); }), 'Reading the books');
    return () => { live = false; };
  }, [store]);

  const collectionsKey = collections.map((each) => `${each.id}\n${each.uid}`).join('\n');
  useEffect(() => {
    if (collectionsKey) runInBackground(followCollections(app), 'Placing books in their collections');
  }, [app, collectionsKey]);

  const shown = useMemo(
    () => (provider ? books.filter((book) => book.collection === collection && book.provider === provider.id) : []),
    [books, collection, provider],
  );
  const urls = useMemo(() => shown.map((book) => coverUrl(app, book)), [app, shown]);
  const shapesRead = useCoverShapes(urls);

  const cards = useMemo((): AnyAsset[] => {
    const covers = urls.map((url) => coverShapes.get(url) ?? DEFAULT_COVER);
    const shelf = covers.reduce((tallest, cover) => Math.max(tallest, heightShare(cover)), 0);
    const next = shown.map((book, index) => bookCard(app, book, provider ? providerCalls.status(provider, book.id) : null, { cover: covers[index] ?? DEFAULT_COVER, shelf }));
    previous.current = reconcileAssets(previous.current, next);
    return previous.current;
  }, [app, shown, urls, provider, changes, shapesRead]);

  return { cards, loaded };
}
