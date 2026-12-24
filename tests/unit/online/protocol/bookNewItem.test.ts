import { describe, expect, it } from 'vitest';
import {
  copyIds, GM_LEVEL, isInventoryFull, isPlayerBookType, ITEM_ADD_GM_LEVEL, itemsAdded, itemSize, MAX_BOOK_ITEMS, MAX_BOOK_TITLE, MAX_FIELD_TEXT, MAX_GM_FRAME, MAX_INVENTORY_TEXT, parseBookItem, parseNewItem, parsePlayerBookMessage, plainItemText, roomFor, type BookItem,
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
    const copies = itemsAdded({ t: 'book-item-add', id: ID, count: 3, item: { name: 'Rope', type: 'Gear', price: '1 gp', description: 'Frayed.' } }, 5);
    expect(copies.map(parseBookItem)).toEqual(copies);
    expect(copies[0]).toEqual({ id: ID, name: 'Rope', type: 'Gear', rarity: null, tone: null, price: '1 gp', description: 'Frayed.', properties: [], at: 5 });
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

describe('the room of an inventory', () => {
  it('is 200 items, and as much as one message to all players carries', () => {
    expect(roomFor([], Array.from({ length: 250 }, (_, count) => item(count)))).toBe(MAX_BOOK_ITEMS);
    expect(roomFor(Array.from({ length: MAX_BOOK_ITEMS + 3 }, (_, count) => item(count)), [item(999)])).toBe(0);
    // The worst a player can write: every character takes two as sent.
    const long = Array.from({ length: MAX_BOOK_ITEMS }, (_, count) => item(count, '"'.repeat(MAX_FIELD_TEXT)));
    const room = roomFor([], long);
    expect(room).toBeLessThan(MAX_BOOK_ITEMS);
    const sent = JSON.stringify(long.slice(0, room)).length;
    expect(sent).toBeLessThanOrEqual(MAX_INVENTORY_TEXT);
    // Never less than an item really takes, or the frame would not hold what the count allows.
    for (const each of [item(1), item(2, 'x'), { ...long[0]!, at: Date.now(), type: 'Gear', rarity: 'Rare', tone: 'legendary' as const, price: '1 gp', properties: [{ label: 'Weight', value: '1 lb' }] }]) expect(itemSize(each)).toBeGreaterThan(JSON.stringify(each).length);
    expect(sent).toBeLessThan(MAX_GM_FRAME);
    expect(roomFor(long.slice(0, room), long.slice(room))).toBe(0);
    expect(roomFor(long.slice(0, room - 1), long.slice(room))).toBe(1);
  });

  it('is used up by items or by characters, whatever an item\'s clock says and in whichever order its fields stand', () => {
    expect([0, MAX_BOOK_ITEMS - 1, MAX_BOOK_ITEMS].map((count) => isInventoryFull(Array.from({ length: count }, (_, at) => item(at))))).toEqual([false, false, true]);
    const long = Array.from({ length: 60 }, (_, count) => item(count, 'x'.repeat(4000)));
    expect([isInventoryFull(long.slice(0, 40)), isInventoryFull(long)]).toEqual([false, true]);
    const { id, name, ...rest } = item(1, 'words');
    expect(itemSize({ ...rest, at: Date.now(), name, id })).toBe(itemSize(item(1, 'words')));
  });
});
