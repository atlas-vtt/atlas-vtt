import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { booksForAtlas } from '../../src/atlas/bookSyncSteps';
import { BookLibrary } from '../../src/library/BookLibrary';
import { Covers } from '../../src/library/covers';
import { pdfVault } from '../library/librarySupport';
import { memoryApp } from '../scanJob/scanFixtures';
import { appWithPictures, atlasTokens } from './atlasTokens';
import { BOOK_PATH, openBook } from './tokenBookRig';

beforeAll(() => {
  vi.stubGlobal('window', globalThis);
});

afterEach(() => {
  vi.restoreAllMocks();
});

const MOVED = 'Shelf/Deep Dwellers (old).pdf';

describe('the PDF of a book the session holds, moved in the vault', () => {
  it('is followed: the library, its entry and what Atlas is told name its new place', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { app, pictures } = appWithPictures(memoryApp());
    const book = await openBook({ library: atlasTokens(pictures), app });
    const vault = pdfVault({ [BOOK_PATH]: 'the book' });
    const library = new BookLibrary({ books: book.books, covers: new Covers(book.books.covers), sessions: book.sessions, vault: () => vault, coverOf: async (_sha, data) => data });
    await library.load();
    vault.move(BOOK_PATH, MOVED);
    await vi.waitFor(() => expect(book.books.entry(book.job.sha256)?.pdf.vaultPath).toBe(MOVED));
    const listed = library.getSnapshot().books.find((each) => each.sha256 === book.job.sha256);
    expect([listed?.pdf, booksForAtlas(library.getSnapshot().books, () => '')[0]?.pdfPath]).toEqual([{ kind: 'vault', path: MOVED }, MOVED]);
    await library.dispose(book.sessions.dispose());
  });
});
