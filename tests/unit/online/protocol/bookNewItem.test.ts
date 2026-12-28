import { describe, expect, it } from 'vitest';
import {
  copyIds, GM_LEVEL, isPlayerBookType, ITEM_ADD_GM_LEVEL, itemsAdded, itemsTaken, MAX_BOOK_ITEMS, MAX_BOOK_TITLE, MAX_FIELD_TEXT, MAX_ITEMS_TAKEN, fitsPlayerFrame, type PlayerBookMessage, parseBookItem, parseNewItem, parsePlayerBookMessage, plainItemText, roomFor, roomIn, type BookItem,
} from '../../../../src/app/online/protocol/index.ts';
import { itemForPlayers } from '../../../../src/app/online/gm/book/bookItem.ts';
import { noteLinkTargets } from '../../../../src/app/services/noteLinkTargets';
import { decodeStatblockLinks } from '../../../../src/app/services/statblockLinks';

const ID = 'a1'.repeat(12);
const item = (count: number, description: string | null = null): BookItem => ({ id: count.toString(16).padStart(24, '0'), name: 'Rope', type: null, rarity: null, tone: null, price: null, description, properties: [], at: 1 });

/** Numbers from 0 up to below `below`, the same ones each time. */
function dice(): (below: number) => number {
  let state = 4711;
  return (below) => {
    state = (state * 48271) % 2147483647;
    return state % below;
  };
}

describe('an item a player adds', () => {
  it('is read with a name alone, trimmed, and says nothing of what is the GM\'s to give', () => {
    const read = parsePlayerBookMessage({ t: 'book-item-add', id: ID, count: 2, item: { name: '  Hemp   rope ', type: '', rarity: 'Legendary', tone: 'legendary', properties: [{ label: 'Damage', value: '9d9' }] }, by: 'someone' });
    expect(read).toEqual({ t: 'book-item-add', id: ID, count: 2, item: { name: 'Hemp rope', type: null, price: null, description: null } });
    expect(isPlayerBookType('book-item-add') && isPlayerBookType('book-party-add')).toBe(true);
    expect(GM_LEVEL).toBeGreaterThanOrEqual(ITEM_ADD_GM_LEVEL);
  });

  it.each<[string, Record<string, unknown>]>([
    ['no name', { item: { name: ' \u200b ' } }],
    ['a name too long', { item: { name: 'x'.repeat(MAX_BOOK_TITLE + 1) } }],
    ['a kind that is no text', { item: { name: 'Rope', type: 7 } }],
    ['a text too long', { item: { name: 'Rope', description: 'x'.repeat(MAX_FIELD_TEXT + 1) } }],
    ['a text of more bytes than a page sends', { item: { name: 'Rope', description: '😀'.repeat(1500) } }],
    ['an id of another shape', { id: '../x' }],
    ['no copies', { count: 0 }],
    ['half a copy', { count: 1.5 }],
    ['more copies than an inventory holds', { count: MAX_BOOK_ITEMS + 1 }],
  ])('is not read with %s', (_, wrong) => {
    expect(parsePlayerBookMessage({ t: 'book-party-add', id: ID, count: 1, item: { name: 'Rope' }, ...wrong })).toBeNull();
  });

  it('has an id of its own for each copy, the same on both sides, each one an item the page reads', () => {
    expect(copyIds('f'.repeat(24), 3)).toEqual(['f'.repeat(24), `${'f'.repeat(21)}000`, `${'f'.repeat(21)}001`]);
    expect(new Set(copyIds(ID, MAX_BOOK_ITEMS)).size).toBe(MAX_BOOK_ITEMS);
    const copies = itemsAdded({ t: 'book-item-add', id: ID, count: 3, item: { name: 'Rope', type: 'Gear', price: '1 gp', description: 'Frayed.' } }, 5, []);
    expect(copies.map(parseBookItem)).toEqual(copies);
    expect(copies[0]).toEqual({ id: ID, name: 'Rope', type: 'Gear', rarity: null, tone: null, price: '1 gp', description: 'Frayed.', properties: [], at: 5 });
  });

  it('reads as the item it is a copy of, stands beside it by time, and is none where that one is gone', () => {
    const blade: BookItem = { ...item(7), name: 'Moon Blade', rarity: 'Rare', tone: 'rare', price: '500 gp', description: 'Glows.', properties: [{ label: 'Damage', value: '1d8' }], at: 3 };
    const read = parsePlayerBookMessage({ t: 'book-item-add', id: ID, count: 2, item: { name: 'Moon Blade' }, of: blade.id });
    if (read?.t !== 'book-item-add') throw new Error('not read');
    expect(read.of).toBe(blade.id);
    expect(itemsAdded(read, 9, [item(1), blade])).toEqual(copyIds(ID, 2).map((copy) => ({ ...blade, id: copy })));
    expect(itemsAdded(read, 9, [item(1)])).toEqual([]);
    expect(parsePlayerBookMessage({ t: 'book-party-add', id: ID, count: 1, item: { name: 'Rope' }, of: blade.id })).toBeNull();
    for (const of of ['../x', 7, null]) expect(parsePlayerBookMessage({ t: 'book-item-add', id: ID, count: 1, item: { name: 'Rope' }, of }), String(of)).toBeNull();
  });
});

describe('the items a player takes out at once', () => {
  const some = (count: number): string[] => Array.from({ length: count }, (_, at) => item(at + 1).id);

  it('are the one named and those with it, as many as one frame carries', () => {
    const message: PlayerBookMessage = { t: 'book-item-delete', id: ID, more: some(MAX_ITEMS_TAKEN - 1) };
    expect(parsePlayerBookMessage({ ...message })).toEqual(message);
    expect(fitsPlayerFrame({ ...message, by: '0a1b2c3d', n: 9_999_999, on: '1234567~0' } as PlayerBookMessage)).toBe(true);
    expect(itemsTaken(message)).toHaveLength(MAX_ITEMS_TAKEN);
    expect(parsePlayerBookMessage({ t: 'book-item-delete', id: ID })).toEqual({ t: 'book-item-delete', id: ID });
  });

  it.each<[string, unknown]>([['too many', some(MAX_ITEMS_TAKEN)], ['none beside it', []], ['one twice', [item(1).id, item(1).id]], ['the first again', [ID]], ['what is no id', ['../x']], ['no list', item(1).id]])('are not read with %s', (_, more) => {
    expect(parsePlayerBookMessage({ t: 'book-item-delete', id: ID, more })).toBeNull();
  });
});

describe('the words a player writes into an item', () => {
  /** Whatever a reader of Atlas's, or Obsidian, may take for a link, an embed, HTML, a block of code or a comment. */
  const PIECES = ['[', '[[', ']', ']]', '![[', '[[]]', '[[a|b]]', '](', '](Secret.md)', '|', '#', '^', '[^1]', '[1]: Secret.md', '<', '<STATBLOCK-WIKI-LINK>', '<STATBLOCK-MARKDOWN-LINK>', '<b hidden>', '</b>', '<!--', '-->', '<%', '%', '%%', '`', '```', '```dataviewjs\n', '~~~', '~', '\\', '\n', ' ', '\u200b', '\u202e', '\ufeff', '\u00ad', '\u0000', 'Secret', 'GM/Secret.md', '&#91;', '&lt;', '$', '!', '(', ')'];

  it('hold no link and nothing that hides or runs, however they are pieced together, and leave the GM\'s Atlas as they came', () => {
    const roll = dice();
    for (let turn = 0; turn < 20_000; turn += 1) {
      const pieces = Array.from({ length: 1 + roll(12) }, () => PIECES[roll(PIECES.length)] ?? '');
      const text = pieces.join('');
      const line = pieces.slice(-3).join('').slice(0, 70);
      const read = parseNewItem({ name: `Rope ${line}`, type: `Gear ${line}`, price: `1 ${line}`, description: `Old. ${text}` });
      if (read === null) throw new Error(`not read: ${JSON.stringify(text)}`);
      const held: BookItem = { ...item(1), ...read };
      expect(itemForPlayers(held), JSON.stringify(text)).toEqual(held);
      for (const words of [read.name, read.type, read.price, read.description]) {
        expect(noteLinkTargets(words ?? ''), JSON.stringify(text)).toEqual([]);
        expect(decodeStatblockLinks(words ?? '')).toBe(words);
        expect(words, JSON.stringify(text)).not.toMatch(/[[\]`]|<[a-z!?/%]|%%|~~~/i);
      }
    }
  });

  it('read as they were meant: emphasis, lists, sums and comparisons stay', () => {
    const text = '**Sharp** and _old_\n- 5 < 6 <= 7, 10% off\n- see (the note)';
    expect(plainItemText(text)).toBe(text);
    expect(plainItemText('![[Secret|the vault]] of [[Orlok]], [x](Secret.md) `d6`')).toBe('the vault of Orlok, (x)(Secret.md) \'d6\'');
    // What stood on both sides of a link stands together without it.
    expect(plainItemText('<[[a|]]b> %[[]]% [[[a]](x)')).toBe('‹b> % (a(x)');
  });
});

describe('the room players have in an inventory', () => {
  const many = (count: number, description: string | null): BookItem[] => Array.from({ length: count }, (_, at) => item(at, description));

  it('is 200 items, and 200 KB of what they say, in bytes: letters of three or four bytes count as such', () => {
    expect([roomIn([]), roomIn(many(199, null)), roomIn(many(MAX_BOOK_ITEMS + 3, null))]).toEqual([200, 1, 0]);
    expect([roomFor([], many(250, null)), roomFor(many(199, null), many(5, null))]).toEqual([200, 1]);
    const [plain, dragon, face] = ['x', '龍', '😀'].map((letter) => roomFor([], many(200, letter.repeat(1000)))) as [number, number, number];
    expect([plain, dragon, face]).toEqual([199, 68, 51]);
  });

  it('says the same whether it is asked of the inventory or of what is to come: full is full, whatever comes', () => {
    for (let count = 1; count < 80; count += 1) {
      const held = many(count, 'x'.repeat(3000));
      expect([roomFor(held, many(1, null)), roomFor(held, many(1, 'x'.repeat(2000)))]).toEqual(roomIn(held) === 0 ? [0, 0] : [1, 1]);
      expect(roomFor([], many(count, 'x'.repeat(3000)))).toBe(Math.min(count, 68));
    }
  });
});
