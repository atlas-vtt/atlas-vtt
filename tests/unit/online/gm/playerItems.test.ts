import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bookIn, BOOKS_LAYOUT, emptyBooks, withBook } from '../../../../src/app/campaigns/players/booksFile';
import { MAX_BOOK_ITEMS, MAX_GM_FRAME, parseGmMessage, type BookItem, type ItemAddMessage, type NoteLinks as SentLinks } from '../../../../src/app/online/protocol/index.ts';
import { BOOK_BURST, REFUSAL_BOOK_MS } from '../../../../src/app/online/gm/book/BookShare.ts';
import { BookShelf } from '../../../../src/app/online/gm/book/BookShelf.ts';
import { withItems } from '../../../../src/app/online/gm/book/bookHoldings.ts';
import { EMPTY_BOOK, type StoredBook, type StoredItem } from '../../../../src/app/online/gm/book/bookStore.ts';
import { afterPartyMove, moveItems, PARTY_BOOK } from '../../../../src/app/online/gm/book/partyMoves.ts';
import { setNoteLinkGate } from '../../../../src/app/online/gm/book/noteLinkGate.ts';
import { withPlayerItems } from '../../../../src/app/online/gm/book/playerItems.ts';
import { workspace, stopNow } from './fakeTable.ts';
import { ANA, BEN, BRANNOCH, BRANNOCH_BOOK, CAL, MIRA, MIRA_BOOK, openTable, traffic, type OpenTable } from './bookTableHarness.ts';
import type { PageMessage } from './playerPages.ts';
import { advanceSettled as advance } from './settled.ts';

vi.mock('../../../../src/app/online/gm/gmMarks.ts', () => ({
  GmMarks: class {
    source(): null {
      return null;
    }
    showPlayers(): void {}
    showPlayerCursors(): void {}
    showPlayerStrokes(): void {}
    dispose(): void {}
  },
}));
vi.mock('../../../../src/app/online/gm/atlasLighting.ts', async (original) => ({ ...(await original<typeof import('../../../../src/app/online/gm/atlasLighting.ts')>()), accentColour: () => '#112233' }));

const id = (count: number): string => (count * 0x1000).toString(16).padStart(24, '0');
const given = (count: number, name: string, more: Partial<StoredItem> = {}): StoredItem => ({ id: id(count), name, type: null, rarity: null, tone: null, price: null, description: null, properties: [], at: count, ...more });
const add = (t: 'book-item-add' | 'book-party-add', count: number, item: object, copies = 1): object => ({ t, id: id(count), item, count: copies });
/** The device's stamp a page gives what it writes. */
const stamped = (body: object, n: number): object => ({ ...body, by: '0a1b2c3d', n });
const names = (book: StoredBook): string[] => book.items.map(({ name }) => name);
const said = (messages: readonly PageMessage[] | undefined): unknown[] => (messages ?? []).map((body) => parseGmMessage(body));

describe('the items players add at a running table', () => {
  let table: OpenTable;
  let shelf: BookShelf;
  /** The targets the players' links were looked up by: a gate that opens every one of them. */
  let asked: string[];

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance', 'Date'] });
    vi.stubGlobal('window', globalThis);
    workspace.leaves = [];
    workspace.presented = null;
    asked = [];
    setNoteLinkGate({
      placeOf: (target) => (asked.push(target), { path: `Open/${target}.md`, heading: null }),
      read: async () => ({ note: { title: 'Secret', body: 'Orlok is the heir.' }, links: new Map(), text: 'Orlok is the heir.' }),
      onChange: () => () => undefined,
    });
    shelf = new BookShelf();
    table = await openTable(shelf, [{ id: ANA, name: 'Ana' }, { id: BEN, name: 'Ben' }, { id: CAL, name: 'Cal' }], { [BRANNOCH]: ANA, [MIRA]: BEN });
    await advance(REFUSAL_BOOK_MS);
    for (const player of [ANA, BEN, CAL]) table.from(player, { t: 'book-parts', bag: true });
    await advance(400);
  });

  afterEach(() => {
    stopNow(table.online);
    setNoteLinkGate(null);
    workspace.assets = null;
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const itemLinks = (player: string): SentLinks['items'] => {
    const last = table.pages.of(player).all().filter(({ t }) => t === 'book-links').at(-1);
    const read = last === undefined ? null : parseGmMessage(last);
    return read?.t === 'book-links' ? read.links.items : undefined;
  };

  it('lie in the bag of the character their player plays, stamped by the GM\'s clock and marked as theirs, and no slip says that the GM gave them', async () => {
    const since = table.pages.mark();
    table.from(ANA, stamped(add('book-item-add', 1, { name: 'Rope', type: 'Gear', price: '1 gp', description: 'Frayed.' }, 2), 1));
    await advance(100);
    const { items } = shelf.of(BRANNOCH_BOOK);
    expect(items).toEqual([0, 1].map((copy) => ({ ...given(1, 'Rope', { type: 'Gear', price: '1 gp', description: 'Frayed.' }), id: (0x1000 + copy).toString(16).padStart(24, '0'), at: expect.any(Number), by: ANA })));
    expect(Math.abs(Date.now() - (items[0]?.at ?? 0))).toBeLessThan(1_000);
    expect(shelf.of(MIRA_BOOK).items).toEqual([]);
    expect(said(table.pages.of(ANA).since(since))).toEqual([{ t: 'book-taken', by: '0a1b2c3d', n: 1, outcome: 'taken', at: expect.any(Number) }]);
    expect(traffic(table.pages.of(BEN).since(since))).not.toContain('Rope');
  });

  it('are added once, however often the page sends them', async () => {
    const rope = stamped(add('book-item-add', 1, { name: 'Rope' }, 3), 1);
    table.from(ANA, rope);
    table.from(ANA, rope);
    // Its GM crashed after the item was on disk and before the number was: it comes under a new one.
    table.from(ANA, stamped(add('book-item-add', 1, { name: 'Rope' }, 3), 2));
    for (let turn = 0; turn < 2; turn += 1) table.from(ANA, add('book-party-add', 2, { name: 'Lamp' }));
    await advance(100);
    expect(names(shelf.of(BRANNOCH_BOOK))).toEqual(['Rope', 'Rope', 'Rope']);
    expect(names(shelf.of(PARTY_BOOK))).toEqual(['Lamp']);
  });

  it('go into the party\'s inventory for everyone, both where two players add at one moment', async () => {
    const since = table.pages.mark();
    table.from(ANA, add('book-party-add', 1, { name: 'Rope' }));
    table.from(BEN, add('book-party-add', 2, { name: 'Lamp' }));
    await advance(100);
    expect(shelf.of(PARTY_BOOK).items.map(({ name, by }) => [name, by])).toEqual([['Rope', ANA], ['Lamp', BEN]]);
    for (const player of [ANA, BEN, CAL]) {
      const sent = said(table.pages.of(player).since(since));
      expect(sent.at(-1), player).toMatchObject({ t: 'book-party', party: { items: [{ name: 'Rope' }, { name: 'Lamp' }] } });
      expect(sent.every((body) => (body as { t: string }).t === 'book-party')).toBe(true);
    }
    // Who wrote what is the GM's to know, and no player is told an id of another.
    expect(traffic(table.pages.of(CAL).since(since))).not.toMatch(new RegExp(`${ANA}|${BEN}`));
  });

  it('go up the GM\'s line once for all players, who each have the inventory', async () => {
    const sent = (): number => table.relay.outbox.told.filter((told) => told.t === 'send' && (told.body as { t: string }).t === 'book-party').length;
    const before = sent();
    table.from(ANA, add('book-party-add', 1, { name: 'Rope' }));
    await advance(100);
    expect(sent()).toBe(before + 1);
    for (const player of [ANA, BEN, CAL]) expect(said(table.pages.of(player).all()).findLast((body) => (body as { t: string }).t === 'book-party'), player).toMatchObject({ party: { items: [{ name: 'Rope' }] } });
  });

  it('are answered again where the inventory already holds them, for a page that waits for it', async () => {
    table.from(ANA, add('book-party-add', 1, { name: 'Rope' }));
    await advance(100);
    const since = table.pages.mark();
    table.from(ANA, add('book-party-add', 1, { name: 'Rope' }));
    await advance(100);
    expect(said(table.pages.of(ANA).since(since))).toMatchObject([{ t: 'book-party', party: { items: [{ id: id(1) }] } }]);
  });

  it('come in as far as there is room, and the player hears how many, or that there is none', async () => {
    const stones = Array.from({ length: MAX_BOOK_ITEMS - 2 }, (_, count) => given(count + 100, 'Stone'));
    for (const key of [BRANNOCH_BOOK, PARTY_BOOK]) shelf.keep(key, withItems(EMPTY_BOOK, stones)!);
    const since = table.pages.mark();
    table.from(ANA, add('book-party-add', 1, { name: 'Rope' }, 5));
    table.from(ANA, stamped(add('book-item-add', 2, { name: 'Lamp' }, 5), 1));
    await advance(100);
    expect(names(shelf.of(PARTY_BOOK)).slice(-3)).toEqual(['Stone', 'Rope', 'Rope']);
    expect(names(shelf.of(BRANNOCH_BOOK)).slice(-3)).toEqual(['Stone', 'Lamp', 'Lamp']);
    expect(said(table.pages.of(ANA).since(since)).map((body) => ({ ...(body as object), party: undefined, bag: undefined, at: undefined }))).toEqual([
      { t: 'book-party' }, { t: 'book-party-refused', reason: 'full', item: id(1), moved: 2, of: 5 },
      { t: 'book-taken', by: '0a1b2c3d', n: 1, outcome: 'taken' }, { t: 'book-bag' }, { t: 'book-party-refused', reason: 'full', item: id(2), moved: 2, of: 5 },
    ]);

    const full = table.pages.mark();
    table.from(ANA, add('book-party-add', 3, { name: 'Bell' }));
    table.from(ANA, stamped(add('book-item-add', 4, { name: 'Bell' }), 2));
    await advance(REFUSAL_BOOK_MS);
    expect(said(table.pages.of(ANA).since(full)).slice(0, 3)).toEqual([
      { t: 'book-party-refused', reason: 'full', item: id(3) }, { t: 'book-taken', by: '0a1b2c3d', n: 2, outcome: 'both', at: expect.any(Number) }, expect.objectContaining({ t: 'book' }),
    ]);
    expect([...names(shelf.of(PARTY_BOOK)), ...names(shelf.of(BRANNOCH_BOOK))]).not.toContain('Bell');
  });

  it('added again after one of its copies went is no news of missing room, and its page is sent the bag as it is', async () => {
    table.from(ANA, stamped(add('book-item-add', 1, { name: 'Rope' }, 3), 1));
    table.from(ANA, stamped({ t: 'book-item-delete', id: id(1) }, 2));
    await advance(100);
    const since = table.pages.mark();
    table.from(ANA, stamped(add('book-item-add', 1, { name: 'Rope' }, 3), 3));
    await advance(100);
    expect(said(table.pages.of(ANA).since(since))).toMatchObject([{ t: 'book-taken', outcome: 'taken' }, { t: 'book-bag', bag: { items: [{ name: 'Rope' }, { name: 'Rope' }] } }]);
    expect(names(shelf.of(BRANNOCH_BOOK))).toEqual(['Rope', 'Rope']);
  });

  it('are as many more of what the GM gave as the player says, each as the GM\'s Atlas holds it, its links open though the first one goes', async () => {
    const blade = given(50, 'Moon Blade', { rarity: 'Rare', tone: 'rare', description: 'Glows near [[Smoke]]. %% cursed %%', properties: [{ label: 'Damage', value: '1d8' }] });
    shelf.keep(BRANNOCH_BOOK, withItems(EMPTY_BOOK, [blade, given(51, 'Rope')], [{ slot: 'main-hand', item: blade.id }])!);
    const more = stamped({ ...add('book-item-add', 1, { name: 'Moon Blade' }, 2), of: blade.id }, 1);
    table.from(ANA, more);
    table.from(ANA, { ...more, n: 2 });
    await advance(400);
    const { items, equipped } = shelf.of(BRANNOCH_BOOK);
    const copies = [0x1000, 0x1001].map((copy) => ({ ...blade, id: copy.toString(16).padStart(24, '0') }));
    expect(items).toEqual([blade, given(51, 'Rope'), ...copies]);
    expect(equipped).toEqual([{ slot: 'main-hand', item: blade.id }]);
    table.from(ANA, stamped({ t: 'book-item-delete', id: blade.id }, 3));
    await advance(400);
    // Nothing the GM wrote for themselves went out
    expect(new Set(itemLinks(ANA)?.map(({ target }) => target))).toEqual(new Set(['Smoke']));
    expect(traffic(table.pages.of(ANA).all())).not.toContain('cursed');
  });

  it('stay theirs where they are more of what a player wrote', async () => {
    table.from(ANA, stamped(add('book-item-add', 1, { name: 'Rope' }), 1));
    table.from(ANA, stamped({ ...add('book-item-add', 2, { name: 'Rope' }, 2), of: id(1) }, 2));
    await advance(100);
    expect(shelf.of(BRANNOCH_BOOK).items.map(({ name, by }) => [name, by])).toEqual([['Rope', ANA], ['Rope', ANA], ['Rope', ANA]]);
  });

  it('are none of an item that is gone or another\'s, and the player is sent the bag as it is', async () => {
    shelf.keep(BRANNOCH_BOOK, withItems(EMPTY_BOOK, [given(51, 'Rope')])!);
    shelf.keep(MIRA_BOOK, withItems(EMPTY_BOOK, [given(60, 'Wand')])!);
    const since = table.pages.mark();
    [given(50, 'Moon Blade'), given(60, 'Wand')].forEach((gone, at) => table.from(ANA, stamped({ ...add('book-item-add', at + 1, { name: gone.name }, 2), of: gone.id }, at + 1)));
    await advance(REFUSAL_BOOK_MS);
    expect(names(shelf.of(BRANNOCH_BOOK))).toEqual(['Rope']);
    expect(said(table.pages.of(ANA).since(since)).filter((body) => (body as { t: string }).t === 'book-taken')).toMatchObject([{ outcome: 'both' }, { outcome: 'both' }]);
    expect(said(table.pages.of(ANA).since(since)).findLast((body) => (body as { t: string }).t === 'book')).toMatchObject({ book: { items: [{ name: 'Rope' }] } });
  });

  it('go again many at once, each out of its slot, whatever of them is gone already', async () => {
    const arrows = Array.from({ length: 5 }, (_, count) => given(count + 100, 'Arrow'));
    shelf.keep(BRANNOCH_BOOK, withItems(EMPTY_BOOK, arrows, [{ slot: 'ammunition', item: arrows[1]!.id }])!);
    table.from(ANA, stamped({ t: 'book-item-delete', id: arrows[4]!.id }, 1));
    const since = table.pages.mark();
    table.from(ANA, stamped({ t: 'book-item-delete', id: arrows[4]!.id, more: [arrows[3]!.id, arrows[1]!.id] }, 2));
    await advance(400);
    expect(shelf.of(BRANNOCH_BOOK)).toMatchObject({ items: [{ id: arrows[0]!.id }, { id: arrows[2]!.id }], equipped: [] });
    expect(said(table.pages.of(ANA).since(since))).toMatchObject([{ t: 'book-taken', outcome: 'taken' }]);
  });

  it('reach their players whole, however much more than one frame carries an inventory holds', async () => {
    const heavy = Array.from({ length: MAX_BOOK_ITEMS }, (_, count) => given(count + 100, 'Spell Scroll', { description: `${count} ${'x'.repeat(3990)}` }));
    expect(JSON.stringify(heavy).length).toBeGreaterThan(MAX_GM_FRAME);
    for (const key of [BRANNOCH_BOOK, PARTY_BOOK]) shelf.keep(key, withItems(EMPTY_BOOK, heavy)!);
    table.relay.outbox.leave(ANA);
    table.relay.outbox.join({ id: ANA, name: 'Ana' });
    await advance(REFUSAL_BOOK_MS);
    table.from(ANA, { t: 'book-parts', bag: true });
    await advance(400);
    table.from(ANA, { t: 'book-party-give', items: [heavy[0]!.id], count: 1 });
    table.from(ANA, { t: 'book-item-delete', id: heavy[1]!.id });
    table.from(ANA, { t: 'book-purse', purse: [{ name: 'Gold', amount: 1 }], from: [{ name: 'Gold', amount: 9 }] });
    await advance(REFUSAL_BOOK_MS);
    const last = (t: string): { items: BookItem[] } => {
      const body = said(table.pages.of(ANA).all()).findLast((message) => (message as { t: string }).t === t) as Record<string, { items: BookItem[] }>;
      return body[t.replace('book-', '')]!;
    };
    expect([last('book').items, last('book-party').items, last('book-bag').items]).toEqual([heavy, heavy, heavy.filter((_, at) => at !== 1)]);
  });

  it('are taken from nobody without a character, and no faster than any other write', async () => {
    table.from(CAL, add('book-item-add', 1, { name: 'Rope' }));
    table.from(CAL, add('book-party-add', 2, { name: 'Rope' }));
    await advance(REFUSAL_BOOK_MS);
    expect(shelf.of(PARTY_BOOK).items).toEqual([]);
    for (let turn = 0; turn < BOOK_BURST + 20; turn += 1) table.from(ANA, add('book-party-add', 10 + turn, { name: 'Lamp' }));
    await advance(10);
    expect(shelf.of(PARTY_BOOK).items.length).toBeLessThanOrEqual(BOOK_BURST);
  });

  describe('open no note', () => {
    const TRAPS = '[[Secret]] ![[Secret]] [x](Secret.md) [[Secret|a tale]] <STATBLOCK-WIKI-LINK>Secret|tale<STATBLOCK-WIKI-LINK> [1]: Secret.md';
    const TRAP = { name: 'Letter [[Secret]]', type: '[[Secret]]', price: '![[Secret]]', description: TRAPS };

    /** Nothing was looked up in the vault, so nothing could be told of it: not what it says, nor that it is there. */
    const opensNothing = (): void => {
      expect(asked).toEqual([]);
      expect([ANA, BEN, CAL].map(itemLinks)).toEqual([undefined, undefined, undefined]);
      expect(traffic([ANA, BEN, CAL].flatMap((player) => table.pages.of(player).all()))).not.toMatch(/\[\[|Orlok/);
    };

    it('for their player or the party, through the bag, the party\'s inventory, another player\'s bag and the log', async () => {
      table.from(ANA, add('book-item-add', 1, TRAP));
      await advance(400);
      opensNothing();
      table.from(ANA, { t: 'book-party-give', items: [id(1)], count: 1 });
      await advance(400);
      opensNothing();
      table.from(BEN, { t: 'log-post', of: { kind: 'item', id: id(1) } });
      table.from(BEN, { t: 'book-party-take', items: [id(1)], count: 1 });
      table.from(BEN, add('book-party-add', 2, TRAP));
      await advance(400);
      expect(shelf.of(MIRA_BOOK).items).toMatchObject([{ by: ANA }]);
      expect(traffic(table.pages.of(CAL).all())).toContain('Letter Secret');
      opensNothing();
    });

    it('once the mark that a player wrote them is lost, as where an older Atlas moved them', async () => {
      table.from(ANA, add('book-item-add', 1, TRAP));
      await advance(100);
      const [{ by: _by, ...unmarked }] = shelf.of(BRANNOCH_BOOK).items as [StoredItem];
      shelf.keep(PARTY_BOOK, withItems(EMPTY_BOOK, [unmarked])!);
      table.from(ANA, { t: 'book-parts', bag: true });
      await advance(400);
      expect(traffic(table.pages.of(ANA).all())).toContain('Letter Secret');
      opensNothing();
    });

    it('where their words hold a link all the same, while the GM\'s own item beside them opens its', async () => {
      const link: Partial<BookItem> = { description: 'See [[Secret]].' };
      shelf.keep(PARTY_BOOK, withItems(EMPTY_BOOK, [given(1, 'Forged', { ...link, by: ANA })])!);
      table.from(BEN, { t: 'book-parts', bag: true });
      await advance(400);
      expect(asked).toEqual([]);
      shelf.keep(PARTY_BOOK, withItems(EMPTY_BOOK, [given(1, 'Map', link)])!);
      table.from(BEN, { t: 'book-parts', bag: true });
      await advance(400);
      expect(itemLinks(BEN)).toEqual([{ target: 'Secret', id: expect.any(String) }]);
    });
  });
});

describe('what players write into an inventory', () => {
  const rope = (count: number, description: string | null = null): ItemAddMessage => ({ t: 'book-item-add', id: id(900), count, item: { name: 'Rope', type: null, price: null, description } });
  const tomes = (count: number, description: string): StoredBook => withItems(EMPTY_BOOK, Array.from({ length: count }, (_, at) => given(at + 1, 'Tome', { description })))!;

  it('is bound by its size, as their page reads it: no comment of the GM\'s and no mark of a player takes any of it', () => {
    expect(withPlayerItems(tomes(60, 'x'.repeat(4000)), rope(1), ANA, 1)).toBeNull();
    expect(withPlayerItems(tomes(60, `Old. %%${'s'.repeat(3900)}%%`), rope(1), ANA, 1)?.added).toBe(1);
    expect(withPlayerItems(EMPTY_BOOK, rope(200, '龍'.repeat(1300)), ANA, 1)?.added).toBe(53);
    expect(afterPartyMove(tomes(3, 'Old.'), tomes(60, 'x'.repeat(4000)), { t: 'book-party-give', items: [id(1)], count: 3 }, 1)).toBe('full');
  });

  it('does not bind the GM, who moves things into an inventory that holds more', () => {
    expect(moveItems(tomes(3, 'Old.'), tomes(60, 'x'.repeat(4000)), [id(1), id(2)], 1)).toMatchObject({ count: 2, to: { items: { length: 62 } } });
  });
});

describe('the mark that a player wrote an item', () => {
  const ROPE = given(1, 'Rope', { by: ANA });

  it('goes along where the item gets another id, since the book it comes to has that one', () => {
    const both = withItems(withItems(EMPTY_BOOK, [given(1, 'Lamp')])!, [ROPE])!;
    expect(both.items.map(({ name, by }) => [name, by])).toEqual([['Lamp', undefined], ['Rope', ANA]]);
    expect(both.items[1]?.id).not.toBe(ROPE.id);
  });

  it('is in the campaign\'s file beside the book, where 0.24 leaves it as it is, and read from inside one as well', () => {
    const bag: StoredBook = { ...EMPTY_BOOK, items: [ROPE, given(2, 'Lamp')] };
    const written = withBook(emptyBooks('c1'), 'mira', bag);
    expect(JSON.stringify(written.books)).not.toContain(ANA);
    expect(written.beside).toEqual({ mira: { items: { [ROPE.id]: { by: ANA } } } });
    // 0.24 writes a book anew from the fields it knows, and every other key of the file as it was.
    const { by: _by, ...known } = ROPE;
    const older = { ...written, books: { mira: { ...EMPTY_BOOK, items: [{ ...known, at: 9 }] } } };
    expect(bookIn(BOOKS_LAYOUT.read(JSON.stringify(older))!, 'mira')?.items).toEqual([{ ...ROPE, at: 9 }]);
    expect(bookIn({ ...emptyBooks('c1'), books: { mira: bag } }, 'mira')).toEqual(bag);
    expect(withBook(written, 'mira', { ...bag, items: [given(2, 'Lamp')] }).beside).toBeUndefined();
  });

  it('is no more than a player\'s id', () => {
    const forged = { ...emptyBooks('c1'), books: { mira: { ...EMPTY_BOOK, items: [{ ...ROPE, by: '<img src=x>' }] } } };
    expect(bookIn(forged, 'mira')?.items).toEqual([{ ...ROPE, by: undefined }]);
  });

  it('is on every copy a player adds', () => {
    const made = withPlayerItems(EMPTY_BOOK, { t: 'book-item-add', id: id(5), count: 3, item: { name: 'Arrow', type: null, price: null, description: null } }, BEN, 7);
    expect(made?.book.items.map(({ by }) => by)).toEqual([BEN, BEN, BEN]);
  });
});
