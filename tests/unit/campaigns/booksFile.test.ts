import { afterEach, describe, expect, it } from 'vitest';
import { CampaignFiles } from '../../../src/app/campaigns/CampaignFiles';
import { CAMPAIGNS_FOLDER } from '../../../src/app/campaigns/campaignPaths';
import { CampaignBooks } from '../../../src/app/campaigns/players/CampaignBooks';
import { bookIn, BOOKS_LAYOUT, emptyBooks, isBooksPath, withBook } from '../../../src/app/campaigns/players/booksFile';
import { EMPTY_BOOK, type StoredBook } from '../../../src/app/online/gm/book/bookStore';
import { createInMemoryApp } from '../../mocks/inMemoryVault';

const FOLDER = `${CAMPAIGNS_FOLDER}/Witherwild`;
const campaignText = `${JSON.stringify({ format: 1, id: 'c1', name: 'Witherwild', createdAt: 1 })}\n`;
const noteId = (count: number): string => count.toString(16).padStart(24, '0');
const bookWith = (count: number): StoredBook => ({ ...EMPTY_BOOK, notes: [{ id: noteId(count), title: `Note ${count}`, body: 'Body', at: count }] });

const opened: ReturnType<typeof createInMemoryApp>[] = [];
const settle = async (): Promise<void> => { for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0)); };

async function device(files: Record<string, string> = { [`${FOLDER}/campaign.json`]: campaignText }): Promise<{ vault: ReturnType<typeof createInMemoryApp>; books: CampaignBooks }> {
  const vault = createInMemoryApp({ files });
  opened.push(vault);
  await CampaignFiles.open(vault.app).load();
  const books = CampaignBooks.open(vault.app);
  await books.whenLoaded();
  return { vault, books };
}

afterEach(() => {
  for (const vault of opened.splice(0)) {
    CampaignBooks.release(vault.app);
    CampaignFiles.release(vault.app);
  }
});

describe('books.json', () => {
  it('lies directly in a campaign\'s folder', () => {
    expect(isBooksPath(`${FOLDER}/books.json`)).toBe(true);
    expect(isBooksPath(`${FOLDER}/deeper/books.json`)).toBe(false);
    expect(isBooksPath(`${FOLDER}/players.json`)).toBe(false);
  });

  it('sets one character\'s book and leaves every other entry as the file held it', () => {
    const held = { ...emptyBooks('c1'), books: { A: bookWith(1), B: { ...bookWith(2), futureField: { kept: true } } } };
    const next = withBook(held, 'A', bookWith(3));
    expect(bookIn(next, 'A')?.notes.map((note) => note.id)).toEqual([noteId(3)]);
    expect((next.books as Record<string, unknown>).B).toBe((held.books as Record<string, unknown>).B);
    expect(withBook(next, 'A', EMPTY_BOOK).books).toEqual({ B: (held.books as Record<string, unknown>).B });
  });

  /** A player's own book with all that Atlas 0.25 added to one: how notes are filed, what is shared, and the last write of a device. */
  const FILED: StoredBook = {
    ...EMPTY_BOOK,
    notes: [{ id: noteId(1), title: 'The ford', body: 'Deep', at: 1, folder: 'Places', place: 1, shared: 'all' }, { id: noteId(2), title: 'Orlok', body: 'Heir?', at: 2, place: 0 }],
    pins: [{ id: noteId(3), x: 0.5, y: 0.25, kind: 'danger', title: 'Mill', body: '', shared: 'gm' }],
    taken: [['0a1b2c3d', 7, 'taken']],
  };

  it('keeps what 0.24.0 does not know of a book through its writing, a device\'s last write above all', () => {
    const ben: StoredBook = { ...EMPTY_BOOK, taken: [['11223344', 2, 'refused']] };
    const written = withBook(withBook(emptyBooks('c1'), 'player:ana', FILED), 'player:ben', ben);
    expect([bookIn(written, 'player:ana'), bookIn(written, 'player:ben')]).toEqual([FILED, ben]);
    // 0.24.0 writes a book anew from the fields it reads and leaves the rest of the file: this is what its own `booksFile.ts` made of
    // that file, after Ana wrote over a note and wrote another, and Ben, whose book it saw none of, wrote his first.
    const blank = { purse: [], slots: { hidden: [], own: [] }, equipped: [] };
    const older = {
      format: 1, campaignId: 'c1',
      books: {
        'player:ana': {
          items: [], notes: [{ id: noteId(1), title: 'The ford', body: 'Dry', at: 9 }, { id: noteId(2), title: 'Orlok', body: 'Heir?', at: 2 }, { id: noteId(5), title: 'New', body: '', at: 10 }],
          pins: [{ id: noteId(3), x: 0.5, y: 0.25, kind: 'danger', title: 'Mill', body: '' }], ...blank,
        },
        'player:ben': { items: [], notes: [{ id: noteId(6), title: 'Ben', body: '', at: 11 }], pins: [], ...blank },
      },
      beside: written.beside,
    };
    const read = BOOKS_LAYOUT.read(JSON.stringify(older))!;
    expect(bookIn(read, 'player:ana')).toEqual({ ...FILED, notes: [{ ...FILED.notes[0], body: 'Dry', at: 9 }, FILED.notes[1], { id: noteId(5), title: 'New', body: '', at: 10 }] });
    expect(bookIn(read, 'player:ben')).toMatchObject({ notes: [{ title: 'Ben' }], taken: ben.taken });
    // What stood beside a note that is gone goes with the next write.
    const without = withBook(read, 'player:ana', { ...FILED, notes: [], pins: [] });
    expect(without.beside).toEqual({ 'player:ana': { taken: FILED.taken }, 'player:ben': { taken: ben.taken } });
  });

  it('keeps every currency of a purse, those past the most an older Atlas reads beside the book', () => {
    const purse = Array.from({ length: 9 }, (_, index) => ({ name: `Favour ${index}`, amount: index }));
    const written = withBook(emptyBooks('c1'), 'mira', { ...EMPTY_BOOK, purse });
    expect(written).toMatchObject({ books: { mira: { purse: purse.slice(0, 6) } }, beside: { mira: { purse: purse.slice(6) } } });
    expect(bookIn(written, 'mira')?.purse).toEqual(purse);
    // An older Atlas spends of what it knows and leaves the rest where it is.
    const spent = { ...written, books: { mira: { ...EMPTY_BOOK, purse: [{ name: 'Favour 1', amount: 0 }] } } };
    expect(bookIn(spent, 'mira')?.purse).toEqual([{ name: 'Favour 1', amount: 0 }, ...purse.slice(6)]);
  });

  it('keeps a share with players by name beside the book through writing and reading the file, in its one form', () => {
    const named: StoredBook = { ...FILED, notes: [{ ...FILED.notes[0]!, shared: ['benbenbenbenbenbenbe', 'gm'] }], pins: [{ ...FILED.pins[0]!, shared: ['cycycycycycycycycycy'] }] };
    const written = withBook(emptyBooks('c1'), 'player:ana', named);
    expect(JSON.stringify(written.books)).not.toMatch(/benben|cycycy/);
    expect(bookIn(BOOKS_LAYOUT.read(JSON.stringify(written))!, 'player:ana')).toEqual(named);
    // Written by hand out of order, it is read in the one form; with a reader that does not read, as shared with nobody.
    const byHand = { ...written, beside: { 'player:ana': { notes: { [noteId(1)]: { shared: ['gm', 'benbenbenbenbenbenbe', 'gm'] } }, pins: { [noteId(3)]: { shared: ['Cy'] } } } } };
    const read = bookIn(BOOKS_LAYOUT.read(JSON.stringify(byHand))!, 'player:ana');
    expect([read?.notes[0]?.shared, read?.pins[0]?.shared]).toEqual([['benbenbenbenbenbenbe', 'gm'], undefined]);
  });

  it('moves out of a book what an Atlas between the two kept in it, as the book is next written', () => {
    const inside = { ...emptyBooks('c1'), books: { 'player:ana': FILED } };
    expect(bookIn(inside, 'player:ana')).toEqual(FILED);
    const moved = withBook(inside, 'player:ana', bookIn(inside, 'player:ana')!);
    expect(bookIn(moved, 'player:ana')).toEqual(FILED);
    expect(JSON.stringify(moved.books)).not.toMatch(/folder|place|shared|taken/);
  });

  it('a later format is never written', async () => {
    const later = `${JSON.stringify({ format: 2, campaignId: 'c1', books: {} })}\n`;
    const { vault, books } = await device({ [`${FOLDER}/campaign.json`]: campaignText, [`${FOLDER}/books.json`]: later });
    expect(books.canChange('c1')).toBe(false);
    expect(books.change('c1', (stored) => withBook(stored, 'A', bookWith(1)))).toBe(false);
    await books.flush();
    expect(vault.files.get(`${FOLDER}/books.json`)).toBe(later);
    const stored = emptyBooks('c1');
    expect(withBook({ ...stored, format: 2 }, 'A', bookWith(1))).toEqual({ ...stored, format: 2 });
  });

  it('creates the file in the campaign\'s folder, and refuses a campaign without one', async () => {
    const { vault, books } = await device();
    expect(books.canChange('c1')).toBe(true);
    expect(books.canChange('nowhere')).toBe(false);
    expect(books.change('nowhere', (stored) => withBook(stored, 'A', bookWith(1)))).toBe(false);
    expect(books.change('c1', (stored) => withBook(stored, 'A', bookWith(1)))).toBe(true);
    await books.flush();
    expect(JSON.parse(vault.files.get(`${FOLDER}/books.json`)!)).toMatchObject({ format: 1, campaignId: 'c1', books: { A: { notes: [{ id: noteId(1) }] } } });
    expect(books.of('c1', 'A')?.notes).toHaveLength(1);
    expect(books.of('c1', 'B')).toBeUndefined();
  });

  it('changing A keeps a book another device wrote for B meanwhile', async () => {
    const { vault, books } = await device();
    books.change('c1', (stored) => withBook(stored, 'A', bookWith(1)));
    await books.flush();
    const path = `${FOLDER}/books.json`;
    // Another device's copy arrives on disk before this device writes again.
    const onDisk = JSON.parse(vault.files.get(path)!) as { books: Record<string, unknown> };
    onDisk.books.B = bookWith(2);
    vault.files.set(path, `${JSON.stringify(onDisk)}\n`);
    books.change('c1', (stored) => withBook(stored, 'A', bookWith(3)));
    await books.flush();
    const written = JSON.parse(vault.files.get(path)!) as { books: Record<string, { notes: { id: string }[] }> };
    expect(written.books.A?.notes.map((note) => note.id)).toEqual([noteId(3)]);
    expect(written.books.B?.notes.map((note) => note.id)).toEqual([noteId(2)]);
    await settle();
  });
});
