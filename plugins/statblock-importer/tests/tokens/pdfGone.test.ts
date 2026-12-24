// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../src/i18n';
import { BookLibrary } from '../../src/library/BookLibrary';
import { Covers } from '../../src/library/covers';
import type { ImporterSettings } from '../../src/plugin/importerSettings';
import { PlaceInbox } from '../../src/read/placeInbox';
import { BookPage } from '../../src/ui/panel/BookPage';
import type { PanelImporter } from '../../src/ui/panel/panelImporter';
import { ScanKeys } from '../../src/ui/read/scanKeys';
import { pdfVault } from '../library/librarySupport';
import { memoryApp } from '../scanJob/scanFixtures';
import { appWithPictures, atlasTokens } from './atlasTokens';
import { BOOK_PATH, openBook } from './tokenBookRig';

// The book's own screens need a laid out page; whether the panel shows the book or says its PDF is missing is what counts here.
vi.mock('../../src/ui/panel/BookShell', () => ({ BookShell: (): React.JSX.Element => React.createElement('p', { className: 'shown-book' }) }));

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

afterEach(() => {
  vi.restoreAllMocks();
});

describe('a book open while its PDF is deleted from the vault', () => {
  it('says its PDF is no longer where it lay in the vault, and offers to find it', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { app, pictures } = appWithPictures(memoryApp());
    const book = await openBook({ library: atlasTokens(pictures), app });
    const vault = pdfVault({ [BOOK_PATH]: 'the book' });
    const library = new BookLibrary({ books: book.books, covers: new Covers(book.books.covers), sessions: book.sessions, vault: () => vault, coverOf: async (_sha, data) => data });
    await library.load();
    const importer = {
      app, settings: {} as ImporterSettings, library, sessions: book.sessions, openBook: (sha256: string) => Promise.resolve(book.sessions.forBook(sha256)),
      pickPdf: () => undefined, findPdf: () => undefined, showLibrary: () => undefined, close: () => undefined, stash: () => undefined, showFull: () => undefined, setShape: () => undefined, onClosing: () => () => undefined, hold: () => () => undefined, widen: () => false, canWiden: () => false,
    } satisfies PanelImporter;
    const host = document.createElement('div');
    const root = createRoot(host);
    const name = { subscribe: () => () => undefined, getSnapshot: () => 'Deep Dwellers' };
    act(() => root.render(React.createElement(BookPage, { sha256: book.job.sha256, keys: new ScanKeys(), inbox: new PlaceInbox(), name, importer })));
    expect(host.querySelector('.shown-book')).not.toBeNull();
    await act(async () => {
      vault.remove(BOOK_PATH);
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect([host.querySelector('.shown-book'), host.querySelector('.asi-library-empty__lede')?.textContent]).toEqual([null, t('library.missing.gone', { title: 'Deep Dwellers', path: BOOK_PATH })]);
    act(() => root.unmount());
    await library.dispose(book.sessions.dispose());
  });
});
