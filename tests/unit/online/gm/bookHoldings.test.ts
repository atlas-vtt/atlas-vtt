import { describe, expect, it } from 'vitest';
import { MAX_BOOK_ITEMS, parseGmMessage, type BookItem } from '../../../../src/app/online/protocol/index.ts';
import { withItems, withoutItems } from '../../../../src/app/online/gm/book/bookHoldings.ts';
import { mergeBooks, migrateBooks } from '../../../../src/app/online/gm/book/bookMigration.ts';
import { EMPTY_BOOK, readStoredBook, type StoredBook } from '../../../../src/app/online/gm/book/bookStore.ts';
import { afterPartyMove } from '../../../../src/app/online/gm/book/partyMoves.ts';

const id = (count: number): string => count.toString(16).padStart(24, '0');
const item = (count: number, name = `Item ${count}`): BookItem => ({ id: id(count), name, type: null, rarity: null, tone: null, price: null, description: null, properties: [], at: count });
const items = (count: number, from = 0): BookItem[] => Array.from({ length: count }, (_, index) => item(from + index));

describe('what comes into a book', () => {
  it('has an id of its own there: two characters an older Atlas gave the same items both put theirs into the party\'s inventory, which every page still reads', () => {
    const migrated: StoredBook[] = [];
    migrateBooks(
      { Cairn: { 'art/x.webp': { ...EMPTY_BOOK, items: [item(1, 'Rope')] } } },
      [{ id: 'a', collection: 'Cairn', imagePath: 'art/x.webp' }, { id: 'b', collection: 'Cairn', imagePath: 'art/x.webp' }],
      (_character, book) => migrated.push(book),
    );
    const party = migrated.reduce((kept, bag) => {
      const moved = afterPartyMove(bag, kept, { t: 'book-party-give', items: [id(1)], count: 1 }, 9);
      if (typeof moved === 'string') throw new Error(moved);
      expect(moved.bag.items).toEqual([]);
      return moved.party;
    }, EMPTY_BOOK);
    expect(party.items.map(({ name }) => name)).toEqual(['Rope', 'Rope']);
    expect(parseGmMessage({ t: 'book-party', party: { items: party.items, purse: party.purse } })).not.toBeNull();
    expect(readStoredBook(JSON.parse(JSON.stringify(party)))?.items).toHaveLength(2);
  });

  it('comes in whole or not at all, and pushes nothing out', () => {
    const book = { ...EMPTY_BOOK, items: items(MAX_BOOK_ITEMS - 1) };
    expect(withItems(book, items(2, 500))).toBeNull();
    expect(withItems(book, items(1, 500))?.items).toEqual([...book.items, item(500)]);
  });

  it('is worn again where its slot is free and still shown, else carried', () => {
    const book: StoredBook = { ...EMPTY_BOOK, items: [item(1)], equipped: [{ slot: 'head', item: id(1) }], slots: { hidden: ['cloak'], own: [] } };
    const worn = [{ slot: 'head', item: id(2) }, { slot: 'cloak', item: id(3) }, { slot: 'neck', item: id(4) }];
    expect(withItems(book, items(3, 2), worn)?.equipped).toEqual([{ slot: 'head', item: id(1) }, { slot: 'neck', item: id(4) }]);
  });

  it('is worn under the id it has now, and nothing is ever worn twice, whatever is handed in: every page still reads the book', () => {
    const book: StoredBook = { ...EMPTY_BOOK, items: [item(1, 'Axe'), item(5, 'Cloak')], equipped: [{ slot: 'off-hand', item: id(1) }, { slot: 'cloak', item: id(5) }] };
    const readable = ({ items: held, purse, slots, equipped }: StoredBook): void => {
      expect(parseGmMessage({ t: 'book-bag', bag: { items: held, purse, slots, equipped } })).toMatchObject({ bag: { equipped } });
      expect(readStoredBook(JSON.parse(JSON.stringify({ ...EMPTY_BOOK, items: held, slots, equipped })))?.equipped).toEqual(equipped);
    };
    // The same axe, worn in the other hand by now.
    const again = withItems(book, [], [{ slot: 'main-hand', item: id(1) }])!;
    expect(again.equipped).toEqual(book.equipped);
    readable(again);
    // Another axe that had its id: it is the one that goes into the free hand.
    const second = withItems(book, [item(1, 'Other axe')], [{ slot: 'main-hand', item: id(1) }])!;
    expect(second.equipped).toEqual([...book.equipped, { slot: 'main-hand', item: second.items[2]!.id }]);
    expect(second.items[2]).toMatchObject({ name: 'Other axe' });
    readable(second);
    const twice = withItems(book, [item(8), item(9)], [{ slot: 'head', item: id(8) }, { slot: 'head', item: id(9) }, { slot: 'neck', item: id(8) }])!;
    expect(twice.equipped).toEqual([...book.equipped, { slot: 'head', item: id(8) }]);
    readable(twice);
  });

  it('read back from its file loses a worn entry that is bad, not all that is worn', () => {
    const stored = { ...EMPTY_BOOK, items: items(4), equipped: [{ slot: 'head', item: id(0) }, { slot: 'nowhere', item: id(1) }, null, { slot: 'neck', item: id(0) }, { slot: 'head', item: id(2) }, { slot: 'cloak', item: id(3) }] };
    expect(readStoredBook(stored)?.equipped).toEqual([{ slot: 'head', item: id(0) }, { slot: 'cloak', item: id(3) }]);
  });

  it('from the book of an older Atlas is the newest there is room for: what the character has already stays, and stays worn', () => {
    const own = { ...EMPTY_BOOK, items: items(MAX_BOOK_ITEMS - 1), equipped: [{ slot: 'head', item: id(0) }] };
    const merged = mergeBooks(own, { ...EMPTY_BOOK, items: [item(0), ...items(3, 500)] });
    expect(merged.items).toEqual([...own.items, item(502)]);
    expect(merged.equipped).toEqual(own.equipped);
    expect(mergeBooks({ ...own, items: items(MAX_BOOK_ITEMS) }, { ...EMPTY_BOOK, items: items(3, 500) }).items).toEqual(items(MAX_BOOK_ITEMS));
  });
});

describe('what leaves a book', () => {
  it('leaves its slot too, and what the book does not hold is passed over', () => {
    const book: StoredBook = { ...EMPTY_BOOK, items: items(3), equipped: [{ slot: 'head', item: id(1) }] };
    expect(withoutItems(book, [id(1), id(9)])).toMatchObject({ items: [item(0), item(2)], equipped: [] });
  });
});
