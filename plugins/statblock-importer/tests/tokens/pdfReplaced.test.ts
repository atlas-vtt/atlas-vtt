import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { bookMenu } from '../../src/atlas/bookProvider';
import { booksForAtlas } from '../../src/atlas/bookSyncSteps';
import { BookLibrary } from '../../src/library/BookLibrary';
import { Covers } from '../../src/library/covers';
import { sha256Hex } from '../../src/library/pdfLocator';
import { bytes, pdfVault } from '../library/librarySupport';
import { memoryApp } from '../scanJob/scanFixtures';
import { appWithPictures, atlasTokens } from './atlasTokens';
import { BOOK_PATH, openBook } from './tokenBookRig';

beforeAll(() => {
  vi.stubGlobal('window', globalThis);
});

afterEach(() => {
  vi.restoreAllMocks();
});

// The book's PDF and another of the same size: only the hash tells them apart.
const RIGHT = 'r'.repeat(1000);
const OTHER = 'o'.repeat(1000);

describe('a book whose PDF was deleted, and another PDF put where it lay', () => {
  it('stays missing, tells Atlas no path and shows no file, until its own PDF comes back', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { app, pictures } = appWithPictures(memoryApp());
    const book = await openBook({ library: atlasTokens(pictures), app, sha: await sha256Hex(bytes(RIGHT)) });
    const vault = pdfVault({ [BOOK_PATH]: RIGHT });
    const library = new BookLibrary({ books: book.books, covers: new Covers(book.books.covers), sessions: book.sessions, vault: () => vault, coverOf: async (_sha, data) => data });
    await library.load();
    const listed = (): { readonly pdf: unknown; readonly toAtlas: string | null | undefined; readonly menu: string[] } => {
      const shown = library.getSnapshot().books.find((each) => each.sha256 === book.job.sha256);
      const menu = shown ? bookMenu(shown, { readAgain: null, reveal: () => undefined, find: () => undefined }).map((item) => item.icon) : [];
      return { pdf: shown?.pdf.kind, toAtlas: booksForAtlas(library.getSnapshot().books, () => '')[0]?.pdfPath, menu };
    };
    vault.remove(BOOK_PATH);
    await vi.waitFor(() => expect(listed().pdf).toBe('missing'));
    vault.add(BOOK_PATH, OTHER);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(listed()).toEqual({ pdf: 'missing', toAtlas: null, menu: ['file-search'] });

    vault.add('Shelf/Found.pdf', RIGHT);
    await vi.waitFor(() => expect(listed()).toEqual({ pdf: 'vault', toAtlas: 'Shelf/Found.pdf', menu: ['folder-open'] }));
    await library.dispose(book.sessions.dispose());
  });
});
