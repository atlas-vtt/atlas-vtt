import { afterEach, beforeEach, vi } from 'vitest';
import type { AtlasBookUpsert, AtlasBooks } from '../../src/atlas/atlasBooks';
import type { Atlas, AtlasSource } from '../../src/atlas/atlas';
import type { TokenLibrary } from '../../src/atlas/atlasLibrary';
import { AtlasBookNames } from '../../src/atlas/atlasBookNames';
import { PROVIDER_ID, type ImporterProvider } from '../../src/atlas/bookProvider';
import { BookSync } from '../../src/atlas/bookSync';
import type { LibrarySnapshot } from '../../src/library/BookLibrary';
import type { LibraryBook } from '../../src/library/libraryModel';
import { atlasWith } from '../scanJob/scanFixtures';

// The book sync as its tests drive it: the importer's books, its library, and Atlas's books.

export const A = 'a'.repeat(64);
export const B = 'b'.repeat(64);
export const COVERS = '.obsidian/plugins/atlas-statblock-importer/covers';

export const book = (sha256: string, more: Partial<LibraryBook> = {}): LibraryBook => ({
  sha256, title: sha256 === A ? 'Deep Dwellers' : 'Sky Lords', stage: { kind: 'read', found: 12 }, pdf: { kind: 'vault', path: `Books/${sha256.slice(0, 1)}.pdf` },
  aspect: null, cover: false, unopened: false, sessionId: null, collectionId: null, changedAt: 1, ...more,
});

/** Atlas's books as Atlas keeps them: what was handed in, by id, with the provider registered. */
export function atlasBooks(): AtlasBooks & { held: Map<string, AtlasBookUpsert & { provider: string }>; provider: { readonly id: string } | null; upserts: AtlasBookUpsert[] } {
  const held = new Map<string, AtlasBookUpsert & { provider: string }>();
  const upserts: AtlasBookUpsert[] = [];
  const books = {
    held, upserts, provider: null as { readonly id: string } | null,
    setProvider: (provider: { readonly id: string }) => {
      books.provider = provider;
      return () => { if (books.provider === provider) books.provider = null; };
    },
    upsert: async (entry: AtlasBookUpsert) => { upserts.push(entry); held.set(entry.id, { ...entry, provider: PROVIDER_ID }); },
    remove: async (id: string) => { held.delete(id); },
    list: async () => [...held.values()].map((entry) => ({ id: entry.id, provider: entry.provider, name: entry.name, collectionId: entry.collectionId ?? 'c1' })),
  };
  return books;
}

/** Atlas's collections as read: c1 (its default), c2 and c3. */
export const COLLECTIONS = { collections: () => ['c1', 'c2', 'c3'].map((id) => ({ id, name: id, systemId: null, statblockRoles: [] })), defaultCollection: () => 'c1' } as unknown as TokenLibrary;

/** Atlas with `books` and its collections read, or away. */
export function withBooks(books: AtlasBooks | null): Atlas | null {
  return books ? atlasWith({ books, tokens: COLLECTIONS }) : null;
}

/** The library as the sync follows it, its books changed by the test; `place` puts a book in a collection, as the library's entries do. */
export function libraryOf(books: LibraryBook[], loaded = true) {
  const listeners = new Set<() => void>();
  const choices = new Set<(sha256: string) => void>();
  let snapshot: LibrarySnapshot = { loaded, books };
  const set = (next: LibraryBook[], nowLoaded = true): void => {
    snapshot = { loaded: nowLoaded, books: next };
    for (const listener of listeners) listener();
  };
  return {
    subscribe: (listener: () => void) => { listeners.add(listener); return () => listeners.delete(listener); },
    getSnapshot: () => snapshot,
    set,
    place: async (sha256: string, collectionId: string) => set(snapshot.books.map((each) => (each.sha256 === sha256 ? { ...each, collectionId } : each)), snapshot.loaded),
    /** The user adds the book to the collection, as `BookLibrary.choose` tells it. */
    choose: (sha256: string, collectionId: string) => {
      if (snapshot.books.some((each) => each.sha256 === sha256 && each.collectionId !== collectionId)) set(snapshot.books.map((each) => (each.sha256 === sha256 ? { ...each, collectionId } : each)), snapshot.loaded);
      for (const listener of [...choices]) listener(sha256);
    },
    onChoice: (listener: (sha256: string) => void) => {
      choices.add(listener);
      return () => choices.delete(listener);
    },
    collectionOf: (sha256: string) => snapshot.books.find((each) => each.sha256 === sha256)?.collectionId ?? null,
  };
}

const stops: (() => void)[] = [];

// The sync waits out a refused call with the window's timers, as everything of a plugin does.
beforeEach(() => {
  vi.stubGlobal('window', globalThis);
});

// A sync left running would ask its Atlas again in a later test, once a refused call's rest is over.
afterEach(() => {
  for (const stop of stops.splice(0)) stop();
});

/** The sync with the importer's provider as Atlas takes it, every call answered; stopped after the test. */
export function syncWithProvider(library: ReturnType<typeof libraryOf>, atlas: AtlasSource) {
  const provider: ImporterProvider = {
    id: PROVIDER_ID, open: vi.fn(), add: vi.fn(), drop: vi.fn(), status: () => null, subscribe: () => () => undefined, menu: () => [], pending: () => [], forget: async () => undefined,
  };
  const names = new AtlasBookNames();
  const running = new BookSync({ library, coverPath: (sha256) => `${COVERS}/${sha256}.png`, atlas, provider, names });
  const stop = running.start();
  stops.push(stop);
  return { running, stop, provider, names };
}

