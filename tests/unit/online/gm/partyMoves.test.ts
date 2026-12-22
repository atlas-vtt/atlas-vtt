import { describe, expect, it } from 'vitest';
import { itemStacks, MAX_BOOK_ITEMS, parseGmMessage, parsePartyMove, type BookItem } from '../../../../src/app/online/protocol/index.ts';
import { EMPTY_BOOK, type StoredBook } from '../../../../src/app/online/gm/book/bookStore.ts';
import { afterPartyMove, moveItems } from '../../../../src/app/online/gm/book/partyMoves.ts';

const id = (count: number): string => count.toString(16).padStart(24, '0');
const item = (count: number, name = `Item ${count}`): BookItem => ({ id: id(count), name, type: null, rarity: null, tone: null, price: null, description: null, properties: [], at: count });
const holding = (...items: BookItem[]): StoredBook => ({ ...EMPTY_BOOK, items });
const names = (book: StoredBook): string[] => book.items.map(({ name }) => name);

function made(outcome: ReturnType<typeof afterPartyMove>): { bag: StoredBook; party: StoredBook } {
  if (typeof outcome === 'string') throw new Error(outcome);
  return outcome;
}

describe('a move between a bag and the party\'s inventory', () => {
  it('takes an item out of its slot into the party, handed over now, and leaves the rest', () => {
    const bag = { ...holding(item(1), item(2)), equipped: [{ slot: 'head', item: id(1) }] };
    const after = made(afterPartyMove(bag, holding(item(3)), { t: 'book-party-give', items: [id(1)], count: 1 }, 99));
    expect(names(after.bag)).toEqual(['Item 2']);
    expect(after.bag.equipped).toEqual([]);
    expect(after.party.items).toEqual([item(3), { ...item(1), at: 99 }]);
  });

  it('gives the item to the first who takes it and tells the second that it is gone', () => {
    const first = made(afterPartyMove(EMPTY_BOOK, holding(item(1)), { t: 'book-party-take', items: [id(1)], count: 1 }, 5));
    expect(names(first.bag)).toEqual(['Item 1']);
    expect(first.party.items).toEqual([]);
    expect(afterPartyMove(EMPTY_BOOK, first.party, { t: 'book-party-take', items: [id(1)], count: 1 }, 6)).toBe('gone');
  });

  it('moves as many as there is room for, the first named first, says how many went, and none where there is no room', () => {
    const full = holding(...Array.from({ length: MAX_BOOK_ITEMS - 50 }, (_, count) => item(count + 1000)));
    const arrows = Array.from({ length: 120 }, (_, count) => item(count + 1, 'Arrow'));
    const named = [...arrows].reverse().map(({ id: arrow }) => arrow);
    const after = made(afterPartyMove(full, holding(...arrows), { t: 'book-party-take', items: named.slice(0, 100), count: 120 }, 9));
    expect(after.short).toEqual({ moved: 50 });
    expect(after.bag.items).toHaveLength(MAX_BOOK_ITEMS);
    expect(after.party.items).toEqual(arrows.slice(0, 70));
    expect(afterPartyMove(after.bag, after.party, { t: 'book-party-take', items: [id(1)], count: 1 }, 9)).toBe('full');
    expect(moveItems(holding(item(1), item(2)), holding(), [id(2), id(1)], 1)).toMatchObject({ count: 2 });
  });

  it('moves all of a stack larger than one move names, but no copy that is worn', () => {
    const bag = { ...holding(item(500, 'Rope'), ...Array.from({ length: 121 }, (_, count) => item(count + 1, 'Arrow'))), equipped: [{ slot: 'ammunition', item: id(7) }] };
    const named = bag.items.map(({ id: held }) => held).filter((held) => held !== id(7) && held !== id(500));
    const after = made(afterPartyMove(bag, EMPTY_BOOK, { t: 'book-party-give', items: named.slice(0, 100), count: 120 }, 9));
    expect(after.short).toBeUndefined();
    expect(after.party.items).toHaveLength(120);
    expect(after.bag.items.map(({ id: held }) => held)).toEqual([id(500), id(7)]);
    expect(after.bag.equipped).toEqual(bag.equipped);
  });

  it('gives two players who each reach for one of two copies one each, though both pages named the same', () => {
    const party = holding(item(1, 'Salve'), item(2, 'Salve'));
    const one = { t: 'book-party-take', items: [id(2), id(1)], count: 1 } as const;
    const first = made(afterPartyMove(EMPTY_BOOK, party, one, 5));
    const second = made(afterPartyMove(EMPTY_BOOK, first.party, one, 6));
    expect([names(first.bag), names(second.bag), names(second.party)]).toEqual([['Salve'], ['Salve'], []]);
    expect(afterPartyMove(EMPTY_BOOK, second.party, one, 7)).toBe('gone');
  });

  it('moves coins by their name in any case, never more than there are', () => {
    const bag = { ...EMPTY_BOOK, purse: [{ name: 'Gold', amount: 10 }] };
    const party = { ...EMPTY_BOOK, purse: [{ name: 'gold', amount: 5 }] };
    const given = made(afterPartyMove(bag, party, { t: 'book-party-coins', coin: 'GOLD', amount: 4 }, 1));
    expect([given.bag.purse, given.party.purse]).toEqual([[{ name: 'Gold', amount: 6 }], [{ name: 'gold', amount: 9 }]]);
    const taken = made(afterPartyMove(given.bag, given.party, { t: 'book-party-coins', coin: 'gold', amount: -9 }, 1));
    expect([taken.bag.purse, taken.party.purse]).toEqual([[{ name: 'Gold', amount: 15 }], []]);
    expect(afterPartyMove(taken.bag, taken.party, { t: 'book-party-coins', coin: 'gold', amount: -1 }, 1)).toBe('gone');
    expect(afterPartyMove(bag, party, { t: 'book-party-coins', coin: 'Gold', amount: 11 }, 1)).toBe('gone');
  });
});

describe('what goes over the wire about the party\'s inventory', () => {
  it('reads a player\'s move only where it names items by their ids, each once, or a whole number of a coin', () => {
    expect(parsePartyMove({ t: 'book-party-take', items: [id(1), id(2)], count: 120, extra: 1 })).toEqual({ t: 'book-party-take', items: [id(1), id(2)], count: 120 });
    for (const items of [[], [id(1), id(1)], ['../x'], 'all', Array.from({ length: 101 }, (_, count) => id(count))]) expect(parsePartyMove({ t: 'book-party-take', items, count: 1 })).toBeNull();
    for (const count of [undefined, 0, 1.5, MAX_BOOK_ITEMS + 1]) expect(parsePartyMove({ t: 'book-party-take', items: [id(1)], count })).toBeNull();
    expect(parsePartyMove({ t: 'book-party-coins', coin: ' Gold ', amount: -3 })).toEqual({ t: 'book-party-coins', coin: 'Gold', amount: -3 });
    for (const amount of [0, 1.5, Number.NaN, '3', 1e12]) expect(parsePartyMove({ t: 'book-party-coins', coin: 'Gold', amount })).toBeNull();
  });

  it('reads what the GM sends, and nothing malformed', () => {
    const party = { items: [item(1)], purse: [{ name: 'Gold', amount: 3 }] };
    expect(parseGmMessage({ t: 'book-party', party })).toEqual({ t: 'book-party', party });
    expect(parseGmMessage({ t: 'book-party', party: { ...party, items: [item(1), item(1)] } })).toBeNull();
    expect(parseGmMessage({ t: 'book-party-refused', reason: 'gone' })).toEqual({ t: 'book-party-refused', reason: 'gone' });
    expect(parseGmMessage({ t: 'book-party-refused', reason: 'full', item: id(1), moved: 50 })).toEqual({ t: 'book-party-refused', reason: 'full', item: id(1), moved: 50 });
    expect(parseGmMessage({ t: 'book-party-refused', reason: 'no' })).toBeNull();
    const bag = { ...party, slots: { hidden: [], own: [] }, equipped: [{ slot: 'head', item: id(1) }, { slot: 'neck', item: id(9) }] };
    expect(parseGmMessage({ t: 'book-bag', bag, heard: 7 })).toMatchObject({ t: 'book-bag', bag: { equipped: [{ slot: 'head', item: id(1) }] }, heard: 7 });
  });
});

describe('copies counted together', () => {
  it('counts what reads alike and never a copy that is worn', () => {
    const items = [item(1, 'Dagger'), item(2, 'Rope'), item(3, 'Dagger'), item(4, 'Dagger')];
    expect(itemStacks(items).map(({ item: shown, ids }) => [shown.name, ids.length])).toEqual([['Dagger', 3], ['Rope', 1]]);
    expect(itemStacks(items, new Set([id(1)])).map(({ ids }) => ids)).toEqual([[id(1)], [id(2)], [id(3), id(4)]]);
  });
});
