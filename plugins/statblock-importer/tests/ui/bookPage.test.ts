// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import type { BookLibrary, LibrarySnapshot } from '../../src/library/BookLibrary';
import type { BookPdf, LibraryBook } from '../../src/library/libraryModel';
import type { BookSession } from '../../src/book/BookSession';
import type { BookSessions } from '../../src/book/BookSessions';
import { BookPage } from '../../src/ui/panel/BookPage';
import type { PanelImporter } from '../../src/ui/panel/panelImporter';
import { usePanel, type Panel } from '../../src/ui/panel/PanelContext';
import type { ImporterSettings } from '../../src/plugin/importerSettings';
import { ScanKeys } from '../../src/ui/read/scanKeys';
import { t } from '../../src/i18n';
import { newReaderRecord } from '../../src/read/readerRecord';
import { PlaceInbox } from '../../src/read/placeInbox';
import { useExtractionStateOr } from '../../src/ui/scan/useExtraction';
import { bookPdf, fiveE } from '../scanJob/scanFixtures';
import { pdfVault } from '../library/librarySupport';
import { atlasSource, makeJob, storeOn } from '../scanJob/scanJobFixtures';
import { bytes, importerRig, pdfApp, pdfWorkers, PAGES } from '../support/importerRig';
import { unloadAfterTest } from '../support/unloadAfterTest';

/** The panel's value as the book's screens get it. */
const seen: { panel: Panel | null } = { panel: null };

// The book's own screens need a laid out page; the screen the job is on, how far its reading is, and the panel's value are what count here.
vi.mock('../../src/ui/panel/BookShell', () => ({
  BookShell: (): React.JSX.Element => {
    seen.panel = usePanel();
    return React.createElement('p', { className: 'step', 'data-phase': useExtractionStateOr((state) => state.phase.kind, 'none') }, useExtractionStateOr((state) => state.step, 'none'));
  },
}));

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

const SHA = 'a'.repeat(64);
/** The book's name as its panel gives it. */
const NAME = { subscribe: () => () => undefined, getSnapshot: () => 'Deep Dwellers' };

/** The library as the page follows it: one book, whose PDF the test moves from missing to found. */
function libraryWith(pdf: BookPdf): { library: BookLibrary; place: (next: BookPdf) => void } {
  const listeners = new Set<() => void>();
  const book = (at: BookPdf): LibraryBook => ({ sha256: SHA, title: 'Deep Dwellers', stage: { kind: 'draft', statblocks: 3, withArt: 0, save: 'unsaved' }, pdf: at, aspect: null, cover: false, unopened: false, sessionId: null, collectionId: null, changedAt: 1 });
  let snapshot: LibrarySnapshot = { loaded: true, books: [book(pdf)] };
  const library = {
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => snapshot,
  } as unknown as BookLibrary;
  return {
    library,
    place: (next) => {
      snapshot = { loaded: true, books: [book(next)] };
      for (const listener of listeners) listener();
    },
  };
}

/** The importer as a book's panel reaches it: `parts` are what the test follows, the rest does nothing. */
function importerWith(parts: Partial<PanelImporter>): PanelImporter {
  return { app: {}, settings: {}, pickPdf: () => undefined, findPdf: () => undefined, showLibrary: () => undefined, onClosing: () => () => undefined, hold: () => () => undefined, ...parts } as PanelImporter;
}

function noJobs(): BookSessions {
  return { subscribe: () => () => undefined, forBook: (): BookSession | null => null } as unknown as BookSessions;
}

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

describe('the page of a book whose PDF is missing', () => {
  it.each(['Find PDF', 'a vault write'])('opens a previously unreadable book at the same path after %s', async (event) => {
    const path = 'Books/Guide.pdf';
    const store = storeOn();
    await store.readers.write(newReaderRecord(bookPdf(SHA, 'Guide.pdf', PAGES, { vaultPath: path })));
    const vault = pdfVault({ [path]: SHA });
    let readable = false;
    const app = pdfApp(new Map([[path, SHA]]), async () => {
      if (!readable) throw new Error('Offline');
      return bytes(SHA);
    });
    const rig = importerRig({ app, store, workers: pdfWorkers((_sha, answer) => answer()), vault, atlas: atlasSource(), stampOf: () => null });
    unloadAfterTest(rig.importer, rig.library, rig.sessions);
    await rig.library.load();
    const importer = importerWith({
      library: rig.library, sessions: rig.sessions, openBook: (sha) => rig.importer.openBook(sha),
      findPdf: ({ sha256 }) => void rig.library.found(sha256, path),
    });
    const host = document.createElement('div');
    const root = createRoot(host);
    unloadAfterTest(() => root.unmount());
    act(() => root.render(React.createElement(BookPage, { sha256: SHA, keys: new ScanKeys(), inbox: new PlaceInbox(), name: NAME, importer })));
    await settle();
    expect(host.textContent).toContain(t('reader.unopened.unavailable', { file: 'Guide.pdf' }));
    expect(host.textContent).not.toContain(t('library.missing.title'));
    readable = true;
    act(() => vault.add('Books/Other.pdf', 'other'));
    await settle();
    expect(rig.sessions.forBook(SHA)).toBeNull();
    act(() => {
      if (event === 'Find PDF') host.querySelector<HTMLButtonElement>('.asi-library-missing__actions button:last-child')?.click();
      else vault.add(path, SHA);
    });
    await settle();
    expect(rig.sessions.forBook(SHA)?.sha256).toBe(SHA);
    expect(host.querySelector('.step')).not.toBeNull();
  });

  it('opens the book once its PDF is found, though the tab already shows it', async () => {
    const { library, place } = libraryWith({ kind: 'missing' });
    // Not found where the library last looked; opened, a moment later, once it is found.
    const openBook = vi.fn((): Promise<BookSession | null> => new Promise(() => undefined)).mockReturnValueOnce(Promise.resolve(null));
    const importer = importerWith({ library, sessions: noJobs(), openBook });
    const host = document.createElement('div');
    const root = createRoot(host);
    act(() => root.render(React.createElement(BookPage, { sha256: SHA, keys: new ScanKeys(), inbox: new PlaceInbox(), name: NAME, importer })));
    await settle();
    expect([openBook.mock.calls.length, host.querySelector('.asi-library-missing') !== null]).toEqual([1, true]);
    act(() => place({ kind: 'vault', path: 'Books/Deep Dwellers.pdf' }));
    await settle();
    expect([openBook.mock.calls.length, host.querySelector('.asi-library-missing') !== null]).toEqual([2, false]);
    act(() => root.unmount());
  });
});

describe('a book never read for statblocks', () => {
  it('opens without reading its pages', async () => {
    const { job } = makeJob([fiveE(1, 'Aboleth')], 8);
    const { library } = libraryWith({ kind: 'vault', path: 'Books/Deep Dwellers.pdf' });
    const sessions = { subscribe: () => () => undefined, forBook: (): BookSession | null => job } as unknown as BookSessions;
    const importer = importerWith({ library, sessions, openBook: () => Promise.resolve(job) });
    const host = document.createElement('div');
    const root = createRoot(host);
    act(() => root.render(React.createElement(BookPage, { sha256: SHA, keys: new ScanKeys(), inbox: new PlaceInbox(), name: NAME, importer })));
    await settle();
    expect([host.querySelector('.step')?.getAttribute('data-phase'), job.extraction]).toEqual(['none', null]);
    act(() => root.unmount());
    job.dispose();
  });
});

describe('a book\'s panel', () => {
  it('gives its screens one value: the book\'s session, settings, keys and ways out', async () => {
    const { job } = makeJob([fiveE(1, 'Aboleth')], 8);
    const { library } = libraryWith({ kind: 'vault', path: 'Books/Deep Dwellers.pdf' });
    const sessions = { subscribe: () => () => undefined, forBook: (): BookSession | null => job } as unknown as BookSessions;
    const settings = { getSnapshot: () => ({ pageLayout: 'spread' }) } as unknown as ImporterSettings;
    const app = {} as PanelImporter['app'];
    const keys = new ScanKeys();
    const showLibrary = vi.fn();
    const pickPdf = vi.fn();
    const importer = importerWith({ app, settings, library, sessions, openBook: () => Promise.resolve(job), showLibrary, pickPdf });
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    // Named in Atlas's library otherwise than its PDF, as the user may rename it there.
    const name = { subscribe: () => () => undefined, getSnapshot: () => 'My bestiary' };
    act(() => root.render(React.createElement(BookPage, { sha256: SHA, keys, inbox: new PlaceInbox(), name, importer })));
    await settle();
    const panel = seen.panel;
    if (!panel) throw new Error('The book\'s screens got no panel.');
    expect([panel.session === job, panel.app === app, panel.settings === settings, panel.keys === keys]).toEqual([true, true, true, true]);
    act(() => {
      panel.showLibrary();
      panel.pickPdf();
    });
    expect([showLibrary.mock.calls.length, pickPdf.mock.calls.length]).toEqual([1, 1]);
    act(() => root.unmount());
    host.remove();
    job.dispose();
  });
});

describe('a book\'s panel that leaves', () => {
  it('says no PDF is missing while it fades, the book it shows forgotten', async () => {
    const { job } = makeJob([fiveE(1, 'Aboleth')], 8);
    const { library } = libraryWith({ kind: 'vault', path: 'Books/Deep Dwellers.pdf' });
    const listeners = new Set<() => void>();
    let held: BookSession | null = job;
    const sessions = {
      subscribe: (listener: () => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      forBook: (): BookSession | null => held,
    } as unknown as BookSessions;
    let leave = (): void => undefined;
    const onClosing = (listener: () => void): (() => void) => {
      leave = listener;
      return () => undefined;
    };
    const openBook = vi.fn(async (): Promise<BookSession | null> => held);
    const importer = importerWith({ library, sessions, openBook, onClosing });
    const host = document.createElement('div');
    const root = createRoot(host);
    act(() => root.render(React.createElement(BookPage, { sha256: SHA, keys: new ScanKeys(), inbox: new PlaceInbox(), name: NAME, importer })));
    await settle();
    // Forgotten on Atlas's Books tab: the panel starts to go, then the book's job ends.
    act(() => leave());
    held = null;
    act(() => { for (const listener of listeners) listener(); });
    await settle();
    expect([host.querySelector('.asi-library-missing'), openBook.mock.calls.length]).toEqual([null, 0]);
    act(() => root.unmount());
    job.dispose();
  });
});
