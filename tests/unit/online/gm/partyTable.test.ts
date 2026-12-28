import { parseGmMessage, type BookItem } from '../../../../src/app/online/protocol/index.ts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { giveLoot } from '../../../../src/app/loot/lootRecipients';
import type { LootDraw } from '../../../../src/app/loot/lootRoller';
import { BookShelf } from '../../../../src/app/online/gm/book/BookShelf.ts';
import { EMPTY_BOOK, type StoredBook } from '../../../../src/app/online/gm/book/bookStore.ts';
import type { BookChange } from '../../../../src/app/online/gm/book/campaignBookSource.ts';
import { PARTY_BOOK } from '../../../../src/app/online/gm/book/partyMoves.ts';
import { workspace } from './fakeTable.ts';
import { ANA, BEN, CAL, keptBooks, openTable } from './bookTableHarness.ts';
import { advanceSettled as advance } from './settled.ts';
import type { PageMessage } from './playerPages.ts';

vi.mock('../../../../src/app/online/gm/gmMarks.ts', () => ({
  GmMarks: class {
    source(): null {
      return null;
    }
    showPlayers(): void {}
    showPlayerDrags(): void {}
    showPlayerCursors(): void {}
    showPlayerStrokes(): void {}
    dispose(): void {}
  },
}));
vi.mock('../../../../src/app/online/gm/atlasLighting.ts', async (original) => ({ ...(await original<typeof import('../../../../src/app/online/gm/atlasLighting.ts')>()), accentColour: () => '#112233' }));

const id = (count: number): string => count.toString(16).padStart(24, '0');
const item = (count: number, name: string): BookItem => ({ id: id(count), name, type: null, rarity: null, tone: null, price: null, description: null, properties: [], at: count });
const ROPE: LootDraw = { id: 'draw-1', notePath: 'Items/Rope.md', name: 'Rope', source: ['Gear'], description: 'Fifty feet. %%cursed%%', properties: [] };
const HEROES = { brannoch: { assetId: 'lib-brannoch' }, mira: { assetId: 'lib-mira' } };
const PLAYERS = [{ id: ANA, name: 'Ana' }, { id: BEN, name: 'Ben' }];

/** Kept books that the GM changes by hand, as the campaign's own source tells it. */
function campaignSource(): ReturnType<typeof keptBooks> & { edit(key: string, book: StoredBook): void } {
  const kept = keptBooks();
  const listeners = new Set<(change: BookChange) => void>();
  return Object.assign(kept, {
    onChange: (listener: (change: BookChange) => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    edit: (characterId: string, after: StoredBook) => {
      const before = kept.read(characterId) ?? EMPTY_BOOK;
      kept.write(characterId, after);
      for (const listener of listeners) listener({ characterId, before, after, byGm: true });
    },
  });
}

/** What a page reads of the messages it got, by kind. */
const read = (messages: readonly PageMessage[] | undefined): unknown[] => (messages ?? []).map((body) => parseGmMessage(body));

describe('the party\'s inventory at a running table', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance', 'Date'] });
    vi.stubGlobal('window', globalThis);
    workspace.leaves = [];
    workspace.presented = null;
  });

  afterEach(async () => {
    await advance(0);
    workspace.assets = null;
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('goes to pages that read it, and an item two players reach for at once ends with exactly one of them', async () => {
    const source = campaignSource();
    source.write(PARTY_BOOK, { ...EMPTY_BOOK, items: [item(1, 'Horn')], purse: [{ name: 'Gold', amount: 5 }] });
    const shelf = new BookShelf(source);
    const { online, pages, from } = await openTable(shelf, PLAYERS, undefined, undefined, HEROES);
    expect(pages.heard('book-party')).toEqual({});
    for (const player of [ANA, BEN]) from(player, { t: 'book-parts', bag: true });
    await advance(100);
    expect(read(pages.heard('book-party')[ANA])).toEqual([{ t: 'book-party', party: { items: [item(1, 'Horn')], purse: [{ name: 'Gold', amount: 5 }] } }]);

    const since = pages.mark();
    from(ANA, { t: 'book-party-take', items: [id(1)], count: 1 });
    from(BEN, { t: 'book-party-take', items: [id(1)], count: 1 });
    await advance(100);
    expect(shelf.of('lib-brannoch').items.map(({ name }) => name)).toEqual(['Horn']);
    expect(shelf.of('lib-mira').items).toEqual([]);
    expect(shelf.of(PARTY_BOOK).items).toEqual([]);
    expect(pages.since(since, 'book-party-refused')).toEqual({ [BEN]: [{ t: 'book-party-refused', reason: 'gone', item: id(1) }] });
    expect(Object.keys(pages.since(since, 'book-bag'))).toEqual([ANA]);
    expect(Object.keys(pages.since(since, 'book-party')).sort()).toEqual([ANA, BEN]);

    // What is another's cannot be given away, and a player without a character moves nothing.
    from(BEN, { t: 'book-party-give', items: [id(1)], count: 1 });
    from(CAL, { t: 'book-party-coins', coin: 'Gold', amount: -5 });
    await advance(100);
    expect(shelf.of('lib-brannoch').items).toHaveLength(1);
    expect(shelf.of(PARTY_BOOK).purse).toEqual([{ name: 'Gold', amount: 5 }]);
    online.stop();
  });

  it('sends a player what the GM changes by hand in their bag, to a page that reads no bags as the whole book', async () => {
    const source = campaignSource();
    const { online, pages, from } = await openTable(new BookShelf(source), PLAYERS, undefined, undefined, HEROES);
    from(ANA, { t: 'book-parts', bag: true });
    await advance(100);

    let since = pages.mark();
    source.edit('lib-brannoch', { ...EMPTY_BOOK, items: [item(1, 'Rope'), item(2, 'Rope')] });
    source.edit('lib-mira', { ...EMPTY_BOOK, items: [item(3, 'Lamp')] });
    await advance(100);
    // New items arrive as items handed over do.
    expect(read(pages.since(since, 'book-item')[ANA])).toMatchObject([{ item: { id: id(1) } }, { item: { id: id(2) } }]);
    expect(read(pages.since(since, 'book-item')[BEN])).toMatchObject([{ item: { name: 'Lamp' } }]);

    since = pages.mark();
    source.edit('lib-brannoch', { ...EMPTY_BOOK, items: [item(2, 'Rope')] });
    source.edit('lib-mira', EMPTY_BOOK);
    await advance(100);
    expect(read(pages.since(since, 'book-bag')[ANA])).toMatchObject([{ bag: { items: [{ id: id(2) }] } }]);
    expect(pages.since(since, 'book')[ANA]).toBeUndefined();
    expect(read(pages.since(since, 'book')[BEN])).toMatchObject([{ book: { items: [] } }]);
    online.stop();
  });

  it('takes a player\'s edit of their purse as a change against what their page showed, and answers where it comes out otherwise', async () => {
    const source = campaignSource();
    source.write('lib-brannoch', { ...EMPTY_BOOK, purse: [{ name: 'Gold', amount: 37 }] });
    const shelf = new BookShelf(source);
    const { online, pages, from } = await openTable(shelf, PLAYERS, undefined, undefined, HEROES);
    from(ANA, { t: 'book-parts', bag: true });
    await advance(100);
    const since = pages.mark();
    from(ANA, { t: 'book-purse', purse: [{ name: 'Gold', amount: 40 }], from: [{ name: 'Gold', amount: 37 }] });
    await advance(100);
    expect(pages.since(since, 'book-bag')).toEqual({});

    // The GM gave 20 while the player still wrote: neither is lost.
    source.edit('lib-brannoch', { ...EMPTY_BOOK, purse: [{ name: 'Gold', amount: 60 }] });
    from(ANA, { t: 'book-purse', purse: [{ name: 'Gold', amount: 41 }], from: [{ name: 'Gold', amount: 40 }] });
    await advance(100);
    expect(shelf.of('lib-brannoch').purse).toEqual([{ name: 'Gold', amount: 61 }]);
    expect(read(pages.since(since, 'book-bag')[ANA]).at(-1)).toMatchObject({ bag: { purse: [{ name: 'Gold', amount: 61 }] } });
    online.stop();
  });

  it('answers every purse edit that began with another purse than the GM holds, also where it comes to what the player wrote', async () => {
    const source = campaignSource();
    const held = [{ name: 'Gold', amount: 37 }, { name: 'Silver', amount: 4 }];
    source.write('lib-brannoch', { ...EMPTY_BOOK, purse: held });
    const shelf = new BookShelf(source);
    const { online, pages, from } = await openTable(shelf, PLAYERS, undefined, undefined, HEROES);
    from(ANA, { t: 'book-parts', bag: true });
    await advance(100);
    for (const purse of [[{ name: 'Gold', amount: 0 }, held[1]], [held[1]]]) {
      // The GM took 20 while the player spent it all, or took the row away.
      source.edit('lib-brannoch', { ...EMPTY_BOOK, purse: [{ name: 'Gold', amount: 17 }, held[1]!] });
      const since = pages.mark();
      from(ANA, { t: 'book-purse', purse, from: held });
      await advance(100);
      expect(shelf.of('lib-brannoch').purse).toEqual(purse);
      expect(read(pages.since(since, 'book-bag')[ANA])).toMatchObject([{ bag: { purse } }]);
    }
    online.stop();
  });

  it('answers a change of coins before the bag that corrects it, which the page would else count twice', async () => {
    const source = campaignSource();
    source.write('lib-brannoch', { ...EMPTY_BOOK, purse: [{ name: 'Gold', amount: 5 }] });
    const { online, pages, from } = await openTable(new BookShelf(source), PLAYERS, undefined, undefined, HEROES);
    from(ANA, { t: 'book-parts', bag: true });
    await advance(100);
    const since = pages.mark();
    from(ANA, { t: 'book-purse', purse: [{ name: 'Gold', amount: 11 }], from: [{ name: 'Gold', amount: 8 }], n: 7, by: '0a1b2c3d' });
    await advance(100);
    const told = (read(pages.since(since)[ANA]) as { readonly t: string }[]).filter(({ t }) => t === 'book-bag' || t === 'book-taken');
    expect(told).toMatchObject([{ t: 'book-taken', n: 7, outcome: 'taken' }, { t: 'book-bag', bag: { purse: [{ name: 'Gold', amount: 8 }] } }]);
    online.stop();
  });

  it('answers an edit after the bags that do not hold it, and before those that do, so one that crossed a bag is not undone', async () => {
    const source = campaignSource();
    source.write('lib-brannoch', { ...EMPTY_BOOK, items: [item(1, 'Horn'), item(2, 'Axe'), item(3, 'Rope')] });
    const { online, pages, from } = await openTable(new BookShelf(source), PLAYERS, undefined, undefined, HEROES);
    from(ANA, { t: 'book-parts', bag: true });
    await advance(100);
    const since = pages.mark();
    from(ANA, { t: 'book-party-give', items: [id(1)], count: 1 });
    from(ANA, { t: 'book-equip', item: id(2), slot: 'main-hand', n: 42, by: '0a1b2c3d' });
    from(ANA, { t: 'book-party-take', items: [id(1)], count: 1 });
    await advance(100);
    const told = (read(pages.since(since)[ANA]) as { readonly t: string }[]).filter(({ t }) => t === 'book-bag' || t === 'book-taken');
    expect(told).toMatchObject([{ t: 'book-bag', bag: { equipped: [] } }, { t: 'book-taken', n: 42, outcome: 'taken' }, { t: 'book-bag', bag: { equipped: [{ slot: 'main-hand', item: id(2) }] } }]);
    online.stop();
  });

  it('writes a move down at once, and tells a player of the copies that had no room', async () => {
    const source = Object.assign(campaignSource(), { flush: vi.fn() });
    source.write(PARTY_BOOK, { ...EMPTY_BOOK, items: Array.from({ length: 199 }, (_, count) => item(count + 100, 'Stone')) });
    source.write('lib-brannoch', { ...EMPTY_BOOK, items: [item(1, 'Horn'), item(2, 'Horn')] });
    const { online, pages, from } = await openTable(new BookShelf(source), PLAYERS, undefined, undefined, HEROES);
    from(ANA, { t: 'book-parts', bag: true });
    await advance(100);
    const since = pages.mark();
    source.flush.mockClear();
    from(ANA, { t: 'book-party-give', items: [id(2), id(1)], count: 2 });
    expect(source.flush).toHaveBeenCalledOnce();
    await advance(100);
    expect(read(pages.since(since, 'book-party-refused')[ANA])).toEqual([{ t: 'book-party-refused', reason: 'full', item: id(2), moved: 1 }]);
    expect(source.read('lib-brannoch')?.items).toEqual([item(1, 'Horn')]);
    online.stop();
  });

  it('hands items to the party and to a player who is away, who finds it on coming back, without the GM\'s comments', async () => {
    const shelf = new BookShelf(keptBooks());
    const { online, relay, pages, from } = await openTable(shelf, PLAYERS, undefined, undefined, HEROES);
    from(ANA, { t: 'book-parts', bag: true });
    relay.outbox.leave(BEN);
    await advance(100);
    const since = pages.mark();
    expect(giveLoot(BEN, ROPE, 2)).toBe(2);
    expect(giveLoot(PARTY_BOOK, ROPE)).toBe(1);
    await advance(100);
    expect(shelf.of('lib-mira').items.map(({ name }) => name)).toEqual(['Rope', 'Rope']);
    expect(read(pages.since(since, 'book-party')[ANA])).toMatchObject([{ party: { items: [{ name: 'Rope', description: 'Fifty feet.' }] } }]);
    expect(pages.since(since, 'book-item')).toEqual({});
    relay.outbox.join({ id: BEN, name: 'Ben' });
    await advance(1_000);
    expect(read(pages.since(since, 'book')[BEN]).at(-1)).toMatchObject({ book: { items: [{ name: 'Rope' }, { name: 'Rope' }] } });
    online.stop();
  });
});
