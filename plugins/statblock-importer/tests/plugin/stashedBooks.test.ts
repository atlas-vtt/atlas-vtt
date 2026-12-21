// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { View, type App, type EventRef, type WorkspaceLeaf } from 'obsidian';
import type { AtlasSource } from '../../src/atlas/atlas';
import type { StashCardMeta, StashCardSpec } from '../../src/panels/externalStash';
import { addStashedBook, readStashedBooks, removeStashedBook, removeStashedBookAll, STASHED_BOOKS_KEY, writeStashedBooks } from '../../src/panels/stashedBooks';
import type { BookOverlay, OverlayImporter } from '../../src/plugin/BookOverlay';
import { StashedBooks } from '../../src/plugin/StashedBooks';

function makeStorage(initial: Record<string, unknown> = {}) {
  const map = new Map<string, unknown>(Object.entries(initial));
  return {
    loadLocalStorage: (key: string): unknown => map.get(key) ?? null,
    saveLocalStorage: (key: string, value: unknown): void => { map.set(key, value); },
    raw: map,
  };
}

class FakeView extends View {
  constructor(private readonly type: string) {
    super(null as unknown as WorkspaceLeaf);
  }
  getViewType(): string { return this.type; }
  getDisplayText(): string { return this.type; }
}

function makeHarness(initialStored: readonly string[] = []) {
  const storage = makeStorage(initialStored.length > 0 ? { [STASHED_BOOKS_KEY]: [...initialStored] } : {});
  let activeType: string | null = 'atlas-vtt';
  const leafListeners = new Set<(leaf: WorkspaceLeaf | null) => void>();
  const app = {
    loadLocalStorage: storage.loadLocalStorage,
    saveLocalStorage: storage.saveLocalStorage,
    workspace: {
      getActiveViewOfType: () => (activeType ? new FakeView(activeType) : null),
      on: (name: string, fn: (leaf: WorkspaceLeaf | null) => void): EventRef => {
        if (name === 'active-leaf-change') leafListeners.add(fn);
        return { fn } as unknown as EventRef;
      },
      offref: (ref: EventRef): void => {
        const fn = (ref as unknown as { fn?: (leaf: WorkspaceLeaf | null) => void }).fn;
        if (fn) leafListeners.delete(fn);
      },
    },
  } as unknown as App;

  let atlasReady = true;
  const atlasListeners = new Set<() => void>();
  const atlas: Pick<AtlasSource, 'getSnapshot' | 'subscribe'> = {
    getSnapshot: () => (atlasReady ? ({ views: {} } as ReturnType<AtlasSource['getSnapshot']>) : null),
    subscribe: (listener) => { atlasListeners.add(listener); return () => { atlasListeners.delete(listener); }; },
  };

  let loaded = true;
  let books = [
    { sha256: 'book-a', title: 'Bestiary', pdf: { kind: 'vault' as const, path: 'mm.pdf' } },
    { sha256: 'book-b', title: 'Core Rules', pdf: { kind: 'vault' as const, path: 'phb.pdf' } },
  ];
  const libraryListeners = new Set<() => void>();
  const coverListeners = new Set<() => void>();
  const nameListeners = new Set<() => void>();
  const coverUrls = new Map<string, string>([['book-a', 'cover-a'], ['book-b', 'cover-b']]);
  const atlasTitles = new Map<string, string>();

  const importer = {
    library: {
      getSnapshot: () => ({ loaded, books }),
      subscribe: (fn: () => void) => { libraryListeners.add(fn); return () => libraryListeners.delete(fn); },
    },
    covers: {
      getSnapshot: () => new Set(coverUrls.keys()),
      src: (sha256: string) => coverUrls.get(sha256) ?? '',
      subscribe: (fn: () => void) => { coverListeners.add(fn); return () => coverListeners.delete(fn); },
    },
    atlasNames: {
      name: (sha256: string) => atlasTitles.get(sha256) ?? null,
      subscribe: (fn: () => void) => { nameListeners.add(fn); return () => nameListeners.delete(fn); },
    },
    sessions: {},
  } as unknown as OverlayImporter;

  const mounted: { spec: StashCardSpec; removed: boolean; metas: { label?: string; cover?: string | null }[] }[] = [];
  const openViews = new Set<string>();
  const showView = vi.fn(async () => undefined);
  const overlay: Pick<BookOverlay, 'hasView' | 'showView' | 'stashCard' | 'useStash'> = {
    hasView: (key) => openViews.has(key),
    showView,
    useStash: vi.fn(),
    stashCard: (spec) => {
      const entry = { spec, removed: false, metas: [] as { label?: string; cover?: string | null }[] };
      mounted.push(entry);
      const setMeta: StashCardMeta = (change) => { entry.metas.push(change); };
      spec.onReady?.(setMeta);
      return () => { entry.removed = true; };
    },
  };

  return {
    app, atlas, importer, overlay, storage, mounted, openViews, showView,
    setActiveType: (type: string | null) => {
      activeType = type;
      const leaf = type ? ({ view: new FakeView(type) } as unknown as WorkspaceLeaf) : null;
      for (const fn of leafListeners) fn(leaf);
    },
    setLoaded: (next: boolean) => { loaded = next; for (const fn of libraryListeners) fn(); },
    setBooks: (next: typeof books) => { books = next; for (const fn of libraryListeners) fn(); },
    setAtlasReady: (next: boolean) => { atlasReady = next; for (const fn of atlasListeners) fn(); },
    setAtlasName: (sha256: string, title: string) => { atlasTitles.set(sha256, title); for (const fn of nameListeners) fn(); },
  };
}

describe('stashedBooks storage helpers', () => {
  it('reads, deduplicates, reorders, and removes stashed book keys cleanly', () => {
    const storage = makeStorage();
    expect(readStashedBooks(storage)).toEqual([]);
    writeStashedBooks(storage, ['a', 'b', 'a', '', '  ']);
    expect(readStashedBooks(storage)).toEqual(['a', 'b']);

    const moved = addStashedBook(['a', 'b', 'c'], 'a');
    expect(moved).toEqual(['b', 'c', 'a']);
    expect(removeStashedBook(moved, 'c')).toEqual(['b', 'a']);
    expect(removeStashedBookAll(['a', 'a~2', 'b', 'a~3'], 'a')).toEqual(['b']);
  });
});

describe('StashedBooks persistence and lazy restore', () => {
  it('persists stashed books in order across reloads and restores them lazily without opening PDFs', () => {
    const first = makeHarness();
    const s1 = new StashedBooks({ app: first.app, atlas: first.atlas, importer: first.importer, overlay: first.overlay });
    const stop1 = s1.start();
    s1.stashed('book-a');
    s1.stashed('book-b');
    // Unload / Obsidian reload stops the controller without clearing stored keys.
    stop1();

    const stored = readStashedBooks(first.storage);
    expect(stored).toEqual(['book-a', 'book-b']);

    const second = makeHarness(stored);
    const s2 = new StashedBooks({ app: second.app, atlas: second.atlas, importer: second.importer, overlay: second.overlay });
    const stop2 = s2.start();
    expect(second.mounted.map((card) => ({ label: card.spec.label, cover: card.spec.cover }))).toEqual([
      { label: 'Bestiary', cover: 'cover-a' },
      { label: 'Core Rules', cover: 'cover-b' },
    ]);
    expect(second.showView).not.toHaveBeenCalled();
    stop2();
  });

  it('waits until an Atlas tab is active before restoring and never hijacks a non-Atlas tab', () => {
    const h = makeHarness(['book-a']);
    h.setActiveType('markdown');
    const stashed = new StashedBooks({ app: h.app, atlas: h.atlas, importer: h.importer, overlay: h.overlay });
    const stop = stashed.start();
    expect(h.mounted).toHaveLength(0);

    h.setActiveType('atlas-vtt-dashboard');
    expect(h.mounted).toHaveLength(1);
    expect(h.mounted[0]?.spec.label).toBe('Bestiary');
    stop();
  });

  it('opens the book and removes it from storage on click, and removes permanently on close', () => {
    const h = makeHarness(['book-a', 'book-b']);
    const stashed = new StashedBooks({ app: h.app, atlas: h.atlas, importer: h.importer, overlay: h.overlay });
    const stop = stashed.start();
    expect(h.mounted).toHaveLength(2);

    h.mounted[0]?.spec.onShow();
    expect(h.showView).toHaveBeenCalledWith('book-a');
    expect(readStashedBooks(h.storage)).toEqual(['book-b']);

    h.mounted[1]?.spec.onClose();
    expect(readStashedBooks(h.storage)).toEqual([]);
    stop();
  });

  it('keeps saved keys intact when an Atlas tab is closed (onDismiss) and restores on the next Atlas tab', () => {
    const h = makeHarness(['book-a']);
    const stashed = new StashedBooks({ app: h.app, atlas: h.atlas, importer: h.importer, overlay: h.overlay });
    const stop = stashed.start();
    expect(h.mounted).toHaveLength(1);

    h.mounted[0]?.spec.onDismiss?.();
    expect(readStashedBooks(h.storage)).toEqual(['book-a']);

    h.setActiveType('atlas-vtt');
    expect(h.mounted).toHaveLength(2);
    stop();
  });

  it('prunes deleted books, clears lazy cards on direct open or forget, and updates live titles', () => {
    const h = makeHarness(['book-a', 'book-a~2', 'deleted-book']);
    const stashed = new StashedBooks({ app: h.app, atlas: h.atlas, importer: h.importer, overlay: h.overlay });
    const stop = stashed.start();
    expect(readStashedBooks(h.storage)).toEqual(['book-a', 'book-a~2']);
    expect(h.mounted.map((card) => card.spec.label)).toEqual(['Bestiary', 'Bestiary · 2']);

    h.setAtlasName('book-a', 'MM 2024');
    expect(h.mounted[0]?.metas.at(-1)?.label).toBe('MM 2024');

    stashed.shown('book-a');
    expect(h.mounted[0]?.removed).toBe(true);
    expect(readStashedBooks(h.storage)).toEqual(['book-a~2']);

    stashed.forgot('book-a');
    expect(h.mounted[1]?.removed).toBe(true);
    expect(readStashedBooks(h.storage)).toEqual([]);
    stop();
  });

  it('retries mounting on the next restore when stashCard fails synchronously or asynchronously via onDismiss', async () => {
    const h = makeHarness(['book-a']);
    let attempt = 0;
    const origStashCard = h.overlay.stashCard;
    h.overlay = {
      ...h.overlay,
      stashCard: (spec) => {
        attempt++;
        if (attempt === 1) {
          spec.onDismiss?.();
          return () => undefined;
        }
        if (attempt === 2) {
          void Promise.resolve().then(() => spec.onDismiss?.());
          return () => undefined;
        }
        return origStashCard(spec);
      },
    };
    const stashed = new StashedBooks({ app: h.app, atlas: h.atlas, importer: h.importer, overlay: h.overlay });
    const stop = stashed.start();
    expect(attempt).toBe(1);
    expect(h.mounted).toHaveLength(0);

    h.setActiveType('atlas-vtt');
    expect(attempt).toBe(2);
    await Promise.resolve();
    expect(h.mounted).toHaveLength(0);

    h.setActiveType('atlas-vtt');
    expect(attempt).toBe(3);
    expect(h.mounted).toHaveLength(1);
    expect(readStashedBooks(h.storage)).toEqual(['book-a']);
    stop();
  });
});
