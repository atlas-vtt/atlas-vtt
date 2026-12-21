import { beforeAll, describe, expect, it, vi } from 'vitest';
import { BookLibrary } from '../../src/library/BookLibrary';
import { Covers } from '../../src/library/covers';
import type { BookDraft } from '../../src/scanJob/book/bookDraft';
import { draftReducer } from '../../src/scanJob/book/draftReducer';
import type { BookSession } from '../../src/book/BookSession';
import type { BookSessions } from '../../src/book/BookSessions';
import { book, bytesOf, pictures, save } from '../scanJob/bookSaveSupport';
import { bookOver } from '../scanJob/scanBookSupport';
import { memoryVault, type MemoryVault } from '../scanJob/scanFixtures';
import { storeOn } from '../scanJob/scanJobFixtures';
import { sessionStandIn } from '../support/sessionStandIn';
import { noJobs, pdfVault } from './librarySupport';
import type { BookFiles } from '../../src/store/bookFiles';
import { BookReader } from '../../src/read/BookReader';
import { newReaderRecord } from '../../src/read/readerRecord';
import { Autosave } from '../../src/store/autosave';

beforeAll(() => {
  vi.stubGlobal('window', globalThis);
});

/** A book saved into a vault in memory, its draft named by a PDF's hash: three notes in `Bestiary`, the ogre's art from the vault. */
async function savedBook(): Promise<{ readonly vault: MemoryVault; readonly draft: BookDraft }> {
  const vault = memoryVault();
  vault.pictures.set('Art/Ogre.webp', bytesOf('webp ogre'));
  const { draft } = await save(vault, book({ type: 'setArt', id: 'statblock-5', art: { kind: 'vault', path: 'Art/Ogre.webp' } }), pictures().draw);
  return { vault, draft: { ...draft, pdf: { ...draft.pdf, sha256: 'a'.repeat(64) } } };
}

async function libraryOver(draft: BookDraft, sessions: BookSessions = noJobs()): Promise<{ readonly library: BookLibrary; readonly drafts: BookFiles<BookDraft> }> {
  const books = storeOn();
  await books.drafts.write(draft);
  const library = new BookLibrary({ books, covers: new Covers(books.covers), sessions, vault: () => pdfVault({}), coverOf: async (_sha, data) => data });
  return { library, drafts: books.drafts };
}

/** The user moves a file in the vault, as Obsidian does. */
function move(vault: MemoryVault, from: string, to: string): void {
  for (const [path, text] of [...vault.files]) {
    if (path !== from && !path.startsWith(`${from}/`)) continue;
    vault.files.delete(path);
    vault.files.set(`${to}${path.slice(from.length)}`, text);
  }
}

function notePaths(draft: BookDraft | null | undefined): string[] {
  return (draft?.saved ?? []).filter((file) => file.of.kind === 'note').map((file) => file.path);
}

describe('a file moved in the vault', () => {
  it('is followed in the draft file of a book no job holds', async () => {
    const { draft } = await savedBook();
    const { library, drafts } = await libraryOver(draft);
    await library.moved('Bestiary/Aboleth.md', 'Lairs/Elder aboleth.md');
    expect(notePaths(await drafts.read(draft.pdf.sha256))).toEqual(['Lairs/Elder aboleth.md', 'Bestiary/Goblin.md', 'Bestiary/Ogre.md']);
  });

  it('of a folder moves everything under it, the notes\' folder and art from the vault included, and the next save writes there', async () => {
    const { vault, draft } = await savedBook();
    const { library, drafts } = await libraryOver(draft);
    move(vault, 'Bestiary', 'Monsters');
    vault.pictures.set('Pictures/Ogre.webp', bytesOf('webp ogre'));
    await Promise.all([library.moved('Bestiary', 'Monsters'), library.moved('Art', 'Pictures')]);
    const moved = await drafts.read(draft.pdf.sha256);
    expect([notePaths(moved), moved?.folder, moved?.statblocks[2]?.art]).toEqual([['Monsters/Aboleth.md', 'Monsters/Goblin.md', 'Monsters/Ogre.md'], 'Monsters', { kind: 'vault', path: 'Pictures/Ogre.webp' }]);
    if (!moved) throw new Error('The draft is gone.');
    const saved = await save(vault, draftReducer(moved, { type: 'setField', id: 'statblock-1', key: 'hp', value: 160 }), pictures().draw);
    expect([saved.failed, [...vault.files.keys()].sort()]).toEqual([0, ['Monsters/Aboleth.md', 'Monsters/Goblin.md', 'Monsters/Ogre.md']]);
    expect(vault.files.get('Monsters/Ogre.md')).toContain('image: Pictures/Ogre.webp');
    expect(vault.files.get('Monsters/Aboleth.md')).toContain('hp: 160');
  });

  it('is followed in a book a job holds through its job, never its draft file, and the next save writes no second note', async () => {
    const { vault, draft } = await savedBook();
    const open = bookOver(draft, {}, vault);
    const job = sessionStandIn({ sha256: draft.pdf.sha256, document: { pagePicture: () => Promise.resolve(bytesOf('cover')) } }, { store: open.store, extraction: { book: open.book } }).session;
    const { library, drafts } = await libraryOver(draft, noJobs([job]));
    move(vault, 'Bestiary/Aboleth.md', 'Lairs/Aboleth.md');
    await library.moved('Bestiary/Aboleth.md', 'Lairs/Aboleth.md');
    expect([notePaths(open.store.getState().draft), notePaths(await drafts.read(draft.pdf.sha256))]).toEqual([
      ['Lairs/Aboleth.md', 'Bestiary/Goblin.md', 'Bestiary/Ogre.md'],
      ['Bestiary/Aboleth.md', 'Bestiary/Goblin.md', 'Bestiary/Ogre.md'],
    ]);
    await open.book.save();
    expect([...vault.files.keys()].sort()).toEqual(['Bestiary/Goblin.md', 'Bestiary/Ogre.md', 'Lairs/Aboleth.md']);
  });

  it('is followed move after move, though they come at once', async () => {
    const { draft } = await savedBook();
    const { library, drafts } = await libraryOver(draft);
    void library.moved('Bestiary/Aboleth.md', 'A/Aboleth.md');
    await library.moved('A/Aboleth.md', 'B/Aboleth.md');
    expect(notePaths(await drafts.read(draft.pdf.sha256))[0]).toBe('B/Aboleth.md');
  });

  it('leaves a draft that records nothing under it as it is', async () => {
    const { draft } = await savedBook();
    expect(draftReducer(draft, { type: 'moved', from: 'Best', to: 'Worst' })).toBe(draft);
    expect(draftReducer(draft, { type: 'moved', from: 'Elsewhere/Aboleth.md', to: 'Lairs/Aboleth.md' })).toBe(draft);
  });
});

describe('a book\'s PDF found elsewhere while a job holds the book', () => {
  it('moves the entry and the job\'s draft and reader record, whose next writes keep the new place', async () => {
    const { draft: saved } = await savedBook();
    const pdf = { ...saved.pdf, vaultPath: 'Books/Deep Dwellers.pdf' };
    const draft = { ...saved, pdf };
    const books = storeOn();
    await books.drafts.write(draft);
    await books.readers.write(newReaderRecord(pdf));
    const open = bookOver(draft, { autosave: new Autosave<BookDraft>(books.drafts, 'draft', 5) });
    const reader = new BookReader(newReaderRecord(pdf), { files: books.readers, page: () => new Promise(() => undefined) });
    const job = sessionStandIn({ sha256: pdf.sha256, pdf, reader, document: { pagePicture: () => Promise.resolve(bytesOf('cover')) } }, { store: open.store, extraction: { book: open.book } }).session;
    const library = new BookLibrary({ books, covers: new Covers(books.covers), sessions: noJobs([job]), vault: () => pdfVault({}), coverOf: async (_sha, data) => data });
    await library.found(pdf.sha256, 'Shelf/Deep Dwellers.pdf');
    open.book.edit({ type: 'toggle', id: 'statblock-1' });
    reader.edit({ type: 'view', page: 2 });
    await Promise.all([open.book.flush(), reader.close()]);
    expect([books.entry(pdf.sha256)?.pdf.vaultPath, (await books.drafts.read(pdf.sha256))?.pdf.vaultPath, (await books.readers.read(pdf.sha256))?.pdf.vaultPath]).toEqual([
      'Shelf/Deep Dwellers.pdf',
      'Shelf/Deep Dwellers.pdf',
      'Shelf/Deep Dwellers.pdf',
    ]);
  });
});
