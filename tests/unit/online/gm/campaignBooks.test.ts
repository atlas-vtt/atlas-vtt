import { afterEach, describe, expect, it, vi } from 'vitest';
import { TFolder } from 'obsidian';
import { CampaignFiles } from '../../../../src/app/campaigns/CampaignFiles';
import { CAMPAIGNS_FOLDER } from '../../../../src/app/campaigns/campaignPaths';
import { CampaignBooks } from '../../../../src/app/campaigns/players/CampaignBooks';
import { withBook } from '../../../../src/app/campaigns/players/booksFile';
import { BookShelf } from '../../../../src/app/online/gm/book/BookShelf.ts';
import { BOOK_WRITE_MS, BoundBookSource, CampaignBookSource, campaignBookSource } from '../../../../src/app/online/gm/book/campaignBookSource.ts';
import { PartyShare } from '../../../../src/app/online/gm/book/PartyShare.ts';
import { moveItems, PARTY_BOOK } from '../../../../src/app/online/gm/book/partyMoves.ts';
import type { BookItem } from '../../../../src/app/online/protocol/index.ts';
import { carryBooksOver } from '../../../../src/app/online/gm/book/legacyBooks.ts';
import { EMPTY_BOOK, type StoredBook } from '../../../../src/app/online/gm/book/bookStore.ts';
import type { Timers } from '../../../../src/app/online/gm/companionTimers.ts';
import { createInMemoryApp } from '../../../mocks/inMemoryVault';

const FOLDER = `${CAMPAIGNS_FOLDER}/Witherwild`;
const PATH = `${FOLDER}/books.json`;
const campaignText = `${JSON.stringify({ format: 1, id: 'c1', name: 'Witherwild', createdAt: 1 })}\n`;
const id = (count: number): string => count.toString(16).padStart(24, '0');
const bookWith = (count: number): StoredBook => ({ ...EMPTY_BOOK, notes: [{ id: id(count), title: `Note ${count}`, body: 'Body', at: count }] });

/** Timers the test moves on by hand. */
function fakeTimers(): Timers & { advance(ms: number): void } {
  let now = 0;
  let next = 1;
  const due = new Map<number, { at: number; run: () => void }>();
  return {
    now: () => now,
    setTimer: (run, ms) => {
      due.set(next, { at: now + ms, run });
      return next++;
    },
    clearTimer: (timer) => void due.delete(timer),
    advance(ms) {
      now += ms;
      for (const [timer, entry] of [...due]) if (entry.at <= now) {
        due.delete(timer);
        entry.run();
      }
    },
  };
}

const opened: ReturnType<typeof createInMemoryApp>[] = [];

async function device(files: Record<string, string> = { [`${FOLDER}/campaign.json`]: campaignText }): Promise<{ vault: ReturnType<typeof createInMemoryApp>; books: CampaignBooks }> {
  const vault = createInMemoryApp({ files });
  opened.push(vault);
  await CampaignFiles.open(vault.app).load();
  const books = CampaignBooks.open(vault.app);
  await books.whenLoaded();
  return { vault, books };
}

/** Another device's version of the books file arrives, as a sync writes it. */
async function deliver(vault: ReturnType<typeof createInMemoryApp>, books: Record<string, StoredBook>): Promise<void> {
  vault.files.set(PATH, `${JSON.stringify({ format: 1, campaignId: 'c1', books })}\n`);
  vault.emit('modify', vault.app.vault.getFileByPath(PATH));
  await vi.waitFor(() => expect(CampaignBooks.forApp(vault.app)?.filed('c1')?.books).toEqual(JSON.parse(JSON.stringify(books))));
}

const fileBooks = (vault: ReturnType<typeof createInMemoryApp>): Record<string, { notes: { id: string }[] }> => (JSON.parse(vault.files.get(PATH) ?? '{"books":{}}') as { books: Record<string, { notes: { id: string }[] }> }).books;

afterEach(() => {
  vi.restoreAllMocks();
  for (const vault of opened.splice(0)) {
    CampaignBooks.release(vault.app);
    CampaignFiles.release(vault.app);
  }
});

describe('the books of the campaign being played', () => {
  it('are read back at once and written to the campaign\'s file BOOK_WRITE_MS after the first change, one write for all of a character\'s changes', async () => {
    const { vault, books } = await device();
    const timers = fakeTimers();
    const shelf = new BookShelf(new CampaignBookSource(books, 'c1', () => timers));
    shelf.keep('lib-a', bookWith(1));
    shelf.keep('lib-a', bookWith(2));
    expect(shelf.of('lib-a').notes.map((note) => note.id)).toEqual([id(2)]);
    timers.advance(BOOK_WRITE_MS - 1);
    await books.flush();
    expect(vault.files.has(PATH)).toBe(false);
    timers.advance(1);
    await books.flush();
    expect(fileBooks(vault)['lib-a']?.notes.map((note) => note.id)).toEqual([id(2)]);
  });

  it('write only the changed character\'s entry, so a book another device wrote stays', async () => {
    const { vault, books } = await device({ [`${FOLDER}/campaign.json`]: campaignText, [PATH]: `${JSON.stringify({ format: 1, campaignId: 'c1', books: { other: bookWith(9) } })}\n` });
    const timers = fakeTimers();
    const source = new CampaignBookSource(books, 'c1', () => timers);
    source.write('lib-a', bookWith(1));
    // The other device's change reaches the disk before this one's write.
    vault.files.set(PATH, `${JSON.stringify({ format: 1, campaignId: 'c1', books: { other: bookWith(9), theirs: bookWith(8) } })}\n`);
    timers.advance(BOOK_WRITE_MS);
    await books.flush();
    expect(Object.keys(fileBooks(vault)).sort()).toEqual(['lib-a', 'other', 'theirs']);
  });

  it('are written at once when flushed, as on unload', async () => {
    const { vault, books } = await device();
    const source = new CampaignBookSource(books, 'c1', fakeTimers);
    source.write('lib-a', bookWith(1));
    source.flush();
    await books.flush();
    expect(Object.keys(fileBooks(vault))).toEqual(['lib-a']);
  });

  it('are changed together or not at all, and nobody hears of a change that is not made', async () => {
    const { vault, books } = await device();
    const source = new CampaignBookSource(books, 'c1', fakeTimers);
    const heard = vi.fn();
    source.onChange(heard);
    expect(source.replace([['lib-a', bookWith(1)], ['', bookWith(2)]])).toBe(false);
    expect(source.read('lib-a')).toBeUndefined();
    expect(heard).not.toHaveBeenCalled();
    source.flush();
    await books.flush();
    expect(vault.files.has(PATH)).toBe(false);
  });

  it('that another device changed are told, once each, but not those written here or waiting here', async () => {
    const { vault, books } = await device({ [`${FOLDER}/campaign.json`]: campaignText, [PATH]: `${JSON.stringify({ format: 1, campaignId: 'c1', books: { theirs: bookWith(1), same: bookWith(5) } })}\n` });
    const source = new CampaignBookSource(books, 'c1', fakeTimers);
    const table = new BoundBookSource();
    table.bind(source);
    const heard: unknown[] = [];
    new BookShelf(table).onGmEdit(({ characterId, before, after, filed }) => heard.push([characterId, before.notes[0]?.id, after.notes[0]?.id, filed]));
    source.write('mine', bookWith(3));
    await deliver(vault, { theirs: bookWith(2), same: bookWith(5), mine: bookWith(4) });
    expect(heard).toEqual([['theirs', id(1), id(2), true]]);
    source.flush();
    await books.flush();
    expect(heard).toHaveLength(1);
    expect(fileBooks(vault).mine?.notes[0]?.id).toBe(id(3));
    await deliver(vault, { theirs: bookWith(2), same: bookWith(5) });
    expect(heard.at(-1)).toEqual(['mine', id(3), undefined, true]);
  });

  it('are told also where only what stands beside a book is another by now, as a share another device wrote', async () => {
    const { vault, books } = await device();
    const source = new CampaignBookSource(books, 'c1', fakeTimers);
    source.write('mine', bookWith(1));
    source.flush();
    await books.flush();
    const heard: unknown[] = [];
    source.onChange(({ before, after }) => heard.push([before.notes[0]?.shared, after.notes[0]?.shared]));
    vault.files.set(PATH, JSON.stringify({ ...JSON.parse(vault.files.get(PATH)!) as object, beside: { mine: { notes: { [id(1)]: { shared: 'all' } } } } }));
    vault.emit('modify', vault.app.vault.getFileByPath(PATH));
    await vi.waitFor(() => expect(heard).toEqual([[undefined, 'all']]));
  });

  it('keep what another device adds to them right after a player\'s move, which is on the disk by then', async () => {
    const thing = (count: number, name: string): BookItem => ({ id: id(count), name, type: null, rarity: null, tone: null, price: null, description: null, properties: [], at: count });
    const { vault, books } = await device();
    const table = new BoundBookSource();
    table.bind(new CampaignBookSource(books, 'c1', fakeTimers));
    const shelf = new BookShelf(table);
    shelf.keep('mira', { ...EMPTY_BOOK, items: [thing(1, 'Horn')] });
    new PartyShare({ send: () => undefined, clock: () => 5, playersOf: () => [], sendBook: () => undefined }, shelf).move('ana', 'mira', { t: 'book-party-give', items: [id(1)], count: 1 });
    await books.flush();
    const party = shelf.of(PARTY_BOOK);
    await deliver(vault, { [PARTY_BOOK]: { ...party, items: [...party.items, thing(2, 'Banner')] } });
    table.flush();
    await books.flush();
    expect(shelf.of(PARTY_BOOK).items.map(({ name }) => name)).toEqual(['Horn', 'Banner']);
  });

  it('keeps both sides of successive handovers together while one character’s note cannot be saved', async () => {
    const { vault, books } = await device();
    const timers = fakeTimers();
    const source = new CampaignBookSource(books, 'c1', () => timers);
    const bound = new BoundBookSource();
    bound.bind(source);
    const shelf = new BookShelf(bound);
    const horn = { id: id(1), name: 'Horn', type: null, rarity: null, tone: null, price: null, description: null, properties: [], at: 1 };
    source.replace([['mira', { ...EMPTY_BOOK, items: [horn] }]]);
    await books.flush();
    shelf.keep('mira', { ...shelf.of('mira'), notes: bookWith(2).notes });
    const save = vi.fn<() => Promise<void>>().mockRejectedValueOnce(new Error('disk full')).mockResolvedValue(undefined);
    shelf.beforeSave('mira', 'Mira.md', save);
    const moved = moveItems(shelf.of('mira'), shelf.of('bram'), [horn.id], 3);
    if (typeof moved === 'string') throw new Error(moved);
    source.replace([['mira', moved.from], ['bram', moved.to]]);
    await expect(shelf.written('mira')).rejects.toThrow();
    new PartyShare({ send: () => undefined, clock: () => 4, playersOf: () => [], sendBook: () => undefined }, shelf).move('ana', 'bram', { t: 'book-party-give', items: [horn.id], count: 1 });
    source.replace([['other', bookWith(5)]]);
    await books.flush();
    expect(fileBooks(vault)).toMatchObject({ mira: { items: [{ name: 'Horn' }] }, other: { notes: [{ id: id(5) }] } });
    expect(fileBooks(vault)[PARTY_BOOK]).toBeUndefined();
    expect(fileBooks(vault).bram).toBeUndefined();
    timers.advance(BOOK_WRITE_MS);
    await shelf.written('mira');
    expect(fileBooks(vault)).toMatchObject({ mira: { items: [] }, [PARTY_BOOK]: { items: [{ name: 'Horn' }] } });
    expect(fileBooks(vault).bram).toBeUndefined();
  });

  it('ends a handover when its save lands, even if a later edit of one book is still waiting', async () => {
    const { vault, books } = await device();
    const source = new CampaignBookSource(books, 'c1', fakeTimers);
    source.replace([['mira', bookWith(1)], ['bram', bookWith(2)]]);
    source.write('mira', bookWith(3));
    source.beforeSave('mira', 'Mira.md', async () => { throw new Error('disk full'); });
    await books.flush();
    source.replace([['bram', bookWith(4)]]);
    await books.flush();
    expect(fileBooks(vault)).toMatchObject({ mira: { notes: [{ id: id(1) }] }, bram: { notes: [{ id: id(4) }] } });
  });

  it('stay in memory while no campaign is bound, or its file is of a later format', async () => {
    const later = `${JSON.stringify({ format: 2, campaignId: 'c1', books: {} })}\n`;
    const { vault, books } = await device({ [`${FOLDER}/campaign.json`]: campaignText, [PATH]: later });
    const bound = new BoundBookSource();
    const shelf = new BookShelf(bound);
    shelf.keep('lib-a', bookWith(1));
    bound.bind(new CampaignBookSource(books, 'c1', fakeTimers));
    shelf.keep('lib-b', bookWith(2));
    bound.flush();
    await books.flush();
    expect(vault.files.get(PATH)).toBe(later);
    expect(shelf.of('lib-a').notes).toHaveLength(1);
    expect(shelf.of('lib-b').notes).toHaveLength(1);
  });

  it('carry an older Atlas\'s books over, a book the file holds staying the file\'s, and leave behind what no token takes over', async () => {
    const { vault, books } = await device({ [`${FOLDER}/campaign.json`]: campaignText, [PATH]: `${JSON.stringify({ format: 1, campaignId: 'c1', books: { 'lib-a': bookWith(1) } })}\n` });
    const tokens = [{ id: 'lib-a', collection: 'Cairn', imagePath: 'art/a.webp' }, { id: 'lib-b', collection: 'Cairn', imagePath: 'art/b.webp' }];
    const stray = bookWith(4);
    const old = { Cairn: { 'art/a.webp': bookWith(2), 'art/b.webp': bookWith(3), 'art/gone.webp': stray } };
    expect(await carryBooksOver(old, tokens, books, 'c1')).toEqual({ Cairn: { 'art/gone.webp': stray } });
    const carried = fileBooks(vault);
    expect(carried['lib-a']?.notes.map((note) => note.id)).toEqual([id(1), id(2)]);
    expect(carried['lib-b']?.notes.map((note) => note.id)).toEqual([id(3)]);
    expect(Object.keys(carried).sort()).toEqual(['lib-a', 'lib-b']);
  });

  it('carry nothing over, and keep everything, when the campaign\'s file cannot take them', async () => {
    const { books } = await device();
    const tokens = [{ id: 'lib-a', collection: 'Cairn', imagePath: 'art/a.webp' }];
    const old = { Cairn: { 'art/a.webp': bookWith(2) } };
    expect(await carryBooksOver(old, tokens, books, 'nowhere')).toBeNull();
    expect(await carryBooksOver({}, tokens, books, 'nowhere')).toEqual({});
  });

  it('follow their campaign\'s folder renamed while changes wait to be written', async () => {
    const { vault, books } = await device({ [`${FOLDER}/campaign.json`]: campaignText, [PATH]: `${JSON.stringify({ format: 1, campaignId: 'c1', books: {} })}\n` });
    const folder = `${CAMPAIGNS_FOLDER}/Witherwood`;
    const reports: boolean[] = [];
    books.change('c1', (stored) => withBook(stored, 'lib-a', bookWith(1)), (saved) => reports.push(saved));
    books.change('c1', (stored) => withBook(stored, 'lib-a', bookWith(2)), (saved) => reports.push(saved));
    for (const name of ['campaign.json', 'books.json']) {
      vault.files.set(`${folder}/${name}`, vault.files.get(`${FOLDER}/${name}`)!);
      vault.files.delete(`${FOLDER}/${name}`);
    }
    vault.emit('rename', new TFolder(folder), FOLDER);
    await books.flush();

    expect(reports).toEqual([true, true]);
    const moved = JSON.parse(vault.files.get(`${folder}/books.json`)!) as { books: Record<string, StoredBook> };
    expect(moved.books['lib-a']?.notes.map((note) => note.id)).toEqual([id(2)]);
    expect(vault.files.has(PATH)).toBe(false);
  });

  it('are created in their campaign\'s folder renamed before the first write ran', async () => {
    const { vault, books } = await device();
    const folder = `${CAMPAIGNS_FOLDER}/Witherwood`;
    const reports: boolean[] = [];
    books.change('c1', (stored) => withBook(stored, 'lib-a', bookWith(1)), (saved) => reports.push(saved));
    vault.files.set(`${folder}/campaign.json`, vault.files.get(`${FOLDER}/campaign.json`)!);
    vault.files.delete(`${FOLDER}/campaign.json`);
    vault.emit('rename', new TFolder(folder), FOLDER);
    await books.flush();

    expect(reports).toEqual([true]);
    expect(Object.keys((JSON.parse(vault.files.get(`${folder}/books.json`)!) as { books: object }).books)).toEqual(['lib-a']);
    expect(vault.files.has(PATH)).toBe(false);
  });

  it('keep everything when the write fails or the file is of a later format', async () => {
    const tokens = [{ id: 'lib-a', collection: 'Cairn', imagePath: 'art/a.webp' }];
    const old = { Cairn: { 'art/a.webp': bookWith(2) } };
    const failing = await device();
    vi.spyOn(failing.vault.app.vault, 'create').mockRejectedValue(new Error('disk full'));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(await carryBooksOver(old, tokens, failing.books, 'c1')).toBeNull();
    expect(failing.vault.files.has(PATH)).toBe(false);

    const later = `${JSON.stringify({ format: 2, campaignId: 'c1', books: {} })}\n`;
    const locked = await device({ [`${FOLDER}/campaign.json`]: campaignText, [PATH]: later });
    expect(await carryBooksOver(old, tokens, locked.books, 'c1')).toBeNull();
    expect(locked.vault.files.get(PATH)).toBe(later);
  });
});
