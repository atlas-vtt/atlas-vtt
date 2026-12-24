// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BookLibrary } from '../../src/library/BookLibrary';
import { Covers } from '../../src/library/covers';
import { pdfVault } from '../library/librarySupport';
import { memoryAdapter } from '../scanJob/scanFixtures';
import { mountPanel } from './tokensPanel';
import { appWithPictures, atlasTokens } from './atlasTokens';
import { memoryApp } from '../scanJob/scanFixtures';
import { openBook } from './tokenBookRig';

afterEach(() => {
  vi.restoreAllMocks();
});

/** The plugin's files of the book: its entry in the books' list, and every file of it but its reader record. */
function kept(disk: ReturnType<typeof memoryAdapter>, sha256: string): unknown {
  const files = [...disk.files].filter(([path]) => path.includes(sha256) && !path.includes('/reader/'));
  const listed = [...disk.files].find(([path]) => path.endsWith('books.json'))?.[1] ?? '{}';
  const entry = (JSON.parse(listed) as { books?: { pdf: { sha256: string }; workedAt?: number }[] }).books?.find((each) => each.pdf.sha256 === sha256);
  if (!entry) throw new Error('The book has no entry.');
  const { workedAt: _workedAt, ...rest } = entry;
  return { files, entry: rest };
}

describe('a book in a collection of Atlas, opened in a build that extracts no statblocks', () => {
  it('writes no draft and changes nothing of its entry but when it was worked on, from opening to closing, its token tool included', async () => {
    const disk = memoryAdapter();
    const vault = memoryApp();
    const { app, pictures } = appWithPictures(vault);
    const sha256 = 'a'.repeat(64);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const book = await openBook({ library: atlasTokens(pictures), app, disk, sha: sha256 });
    const { books } = book;
    await books.place(sha256, 'c1');
    const library = new BookLibrary({ books, covers: new Covers(books.covers), sessions: book.sessions, vault: () => pdfVault({}), coverOf: async (_sha, data) => data });
    await library.load();
    await new Promise((resolve) => setTimeout(resolve, 50));
    const before = kept(disk, sha256);
    const panel = mountPanel({ job: book.job, vault: { app } });
    await panel.settle();
    panel.click(panel.host.querySelector('.asi-reader-tools button'));
    await panel.settle();
    panel.click(panel.host.querySelector('[aria-label="Next pages"]'));
    await panel.settle();
    await new Promise((resolve) => setTimeout(resolve, 700));
    panel.unmount();
    await library.dispose(book.sessions.dispose());
    expect([book.job.tokens !== null, kept(disk, sha256)]).toEqual([true, before]);
  });

  it('gets its draft, in the collection Atlas holds it in, once its first token is drawn', async () => {
    const disk = memoryAdapter();
    const { app, pictures } = appWithPictures(memoryApp());
    const sha256 = 'a'.repeat(64);
    const book = await openBook({ library: atlasTokens(pictures), app, disk, sha: sha256 });
    await book.books.place(sha256, 'c1');
    const work = book.job.open();
    work.book.edit({ type: 'addToken', name: 'Token 1', crop: { page: 1, rect: [10, 10, 70, 70] } });
    await work.book.flush();
    const written = [...disk.files].find(([path]) => path.includes('/drafts/'))?.[1] ?? '{}';
    expect((JSON.parse(written) as { collectionId?: string }).collectionId).toBe('c1');
    await book.sessions.dispose();
  });

  it('leaves no draft once its only token is drawn and removed again, and none when its PDF moves after that', async () => {
    const disk = memoryAdapter();
    const { app, pictures } = appWithPictures(memoryApp());
    const book = await openBook({ library: atlasTokens(pictures), app, disk });
    const work = book.job.open();
    const drafts = (): string[] => [...disk.files.keys()].filter((path) => path.includes('/drafts/'));
    work.book.edit({ type: 'addToken', name: 'Token 1', crop: { page: 1, rect: [10, 10, 70, 70] } });
    await work.book.flush();
    const drawn = drafts().length;
    const token = work.store.getState().draft?.tokens[0]?.id ?? '';
    work.book.edit({ type: 'removeToken', id: token });
    await work.book.flush();
    const removed = drafts().length;
    work.book.edit({ type: 'seen', pdf: { ...book.job.pdf, vaultPath: 'Shelf/Deep Dwellers.pdf' } });
    await work.book.flush();
    expect([drawn, removed, drafts().length]).toEqual([1, 0, 0]);
    await book.sessions.dispose();
    expect(drafts()).toEqual([]);
  });

  it('keeps its draft, with what an import made, once its only token is removed after an import into Atlas\'s library or into the vault alone', async () => {
    const kept = async (intoLibrary: boolean): Promise<[number, number, number]> => {
      const disk = memoryAdapter();
      const { app, pictures } = appWithPictures(memoryApp());
      // The vault takes the pictures a book without Atlas's library writes beside its notes.
      Object.assign(app.vault, { createBinary: async (path: string, data: ArrayBuffer): Promise<void> => void pictures.set(path, new TextDecoder().decode(data)) });
      const book = await openBook({ library: intoLibrary ? atlasTokens(pictures) : null, app, disk });
      const work = book.job.open();
      work.book.edit({ type: 'addToken', name: 'Token 1', crop: { page: 1, rect: [10, 10, 70, 70] } });
      if (intoLibrary) work.book.edit({ type: 'chooseCollection', collectionId: 'c1' });
      await work.book.save();
      work.book.edit({ type: 'removeToken', id: work.store.getState().draft?.tokens[0]?.id ?? '' });
      await work.book.flush();
      const written = [...disk.files].filter(([path]) => path.includes('/drafts/')).map(([, text]) => JSON.parse(text) as { library: unknown[]; saved: unknown[] });
      await book.sessions.dispose();
      return [written.length, written[0]?.library.length ?? 0, written[0]?.saved.length ?? 0];
    };
    expect([await kept(true), await kept(false)]).toEqual([[1, 1, 0], [1, 0, 1]]);
  });

  it('writes no draft where its PDF moves before a token is drawn', async () => {
    const disk = memoryAdapter();
    const { app, pictures } = appWithPictures(memoryApp());
    const book = await openBook({ library: atlasTokens(pictures), app, disk });
    const work = book.job.open();
    work.book.edit({ type: 'seen', pdf: { ...book.job.pdf, vaultPath: 'Shelf/Deep Dwellers.pdf' } });
    await work.book.flush();
    expect([...disk.files.keys()].filter((path) => path.includes('/drafts/'))).toEqual([]);
    await book.sessions.dispose();
  });
});
