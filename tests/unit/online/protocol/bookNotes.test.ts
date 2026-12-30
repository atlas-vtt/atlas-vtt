import { describe, expect, it } from 'vitest';
import {
  fitsPlayerFrame, MAX_NOTE_FOLDER, MAX_PLAYER_FRAME, parseBookCharacter, parseBookNote, parseBookPin, parseBookParts, parseBookQuest, parseGmMessage, parsePlayerMessage, parseTakenWrites, PROTOCOL_VERSION, lastWriteOf, withWrite, writeBase, writeStamp, type TakenWrites,
} from '../../../../src/app/online/protocol/index.ts';

const ID = 'a'.repeat(24);
const OTHER = 'b'.repeat(24);
const NOTE = { id: ID, title: 'The ford', body: 'Deep', at: 5 };
const PIN = { id: ID, x: 0.5, y: 0.25, kind: 'danger', title: 'Mill', body: '' };
const BEN = 'benbenbenbenbenbenbe';
const CY = 'cycycycycycycycycycy';

describe('a note as the GM keeps it', () => {
  it('reads its folder, place and share, and one that does not read is none', () => {
    expect(parseBookNote({ ...NOTE, folder: 'People', place: 3, shared: 'all' })).toEqual({ ...NOTE, folder: 'People', place: 3, shared: 'all' });
    expect(parseBookNote({ ...NOTE, folder: 'x'.repeat(MAX_NOTE_FOLDER + 1), place: -1, shared: 'world' })).toEqual(NOTE);
  });

  it('reads a share of chosen readers in its one form, and one with a reader that does not read as none', () => {
    expect(parseBookNote({ ...NOTE, shared: [CY, 'gm', BEN, CY] })).toEqual({ ...NOTE, shared: ['benbenbenbenbenbenbe', 'cycycycycycycycycycy', 'gm'] });
    expect(parseBookNote({ ...NOTE, shared: ['gm'] })).toEqual({ ...NOTE, shared: 'gm' });
    expect(parseBookNote({ ...NOTE, shared: [BEN, 'Ben'] })).toEqual(NOTE);
    expect(parseBookPin({ ...PIN, shared: [CY, BEN] })).toEqual({ ...PIN, shared: [BEN, CY] });
  });
});

describe('what a player files, orders and shares', () => {
  it('is read cleaned, and malformed not at all', () => {
    expect(parsePlayerMessage({ t: 'book-note-file', id: ID, folder: '  People ' })).toEqual({ t: 'book-note-file', id: ID, folder: 'People' });
    expect(parsePlayerMessage({ t: 'book-note-file', id: ID, folder: null })).toEqual({ t: 'book-note-file', id: ID, folder: null });
    expect(parsePlayerMessage({ t: 'book-note-file', id: ID, folder: '   ' })).toBeNull();
    expect(parsePlayerMessage({ t: 'book-note-order', ids: [ID, OTHER] })).toEqual({ t: 'book-note-order', ids: [ID, OTHER] });
    expect(parsePlayerMessage({ t: 'book-note-order', ids: [ID, ID] })).toBeNull();
    expect(parsePlayerMessage({ t: 'book-share', kind: 'pin', id: ID, with: 'gm' })).toEqual({ t: 'book-share', kind: 'pin', id: ID, with: 'gm' });
    expect(parsePlayerMessage({ t: 'book-share', kind: 'pin', id: ID, with: 'world' })).toBeNull();
    expect(parsePlayerMessage({ t: 'book-share', kind: 'item', id: ID, with: 'gm' })).toBeNull();
    expect(parsePlayerMessage({ t: 'book-share', kind: 'note', id: ID, with: [CY, BEN] })).toEqual({ t: 'book-share', kind: 'note', id: ID, with: [BEN, CY] });
    expect(parsePlayerMessage({ t: 'book-share', kind: 'note', id: ID, with: [] })).toEqual({ t: 'book-share', kind: 'note', id: ID, with: null });
    expect(parsePlayerMessage({ t: 'book-share', kind: 'note', id: ID, with: [BEN, 'all'] })).toBeNull();
    expect(parsePlayerMessage({ t: 'book-share', kind: 'note', id: ID })).toBeNull();
  });
});

describe('what others share', () => {
  it('is read with whose it is, an entry the page cannot read left out', () => {
    const notes = [{ ...NOTE, who: 'p1', by: 'Ana' }, { ...NOTE, id: OTHER }];
    const pins = [{ ...PIN, who: 'p1', by: 'Ana', shared: 'all' }, { ...PIN, id: OTHER, who: 'p1', by: 'Ana', x: 4 }];
    expect(parseGmMessage({ t: 'book-shared', notes, pins })).toEqual({ t: 'book-shared', notes: [{ ...NOTE, who: 'p1', by: 'Ana' }], pins: [{ ...PIN, who: 'p1', by: 'Ana' }] });
    expect(parseGmMessage({ t: 'book-shared', notes: 'all' })).toBeNull();
  });

  it('is read with the campaign\'s other players, each once and one that does not read left out, and without where the GM names none', () => {
    const players = [{ id: BEN, name: ' Ben ', code: '123456' }, { id: CY, name: 'Cy' }, { id: BEN, name: 'Again' }, { id: 'nobody', name: 'X' }, { id: CY.replace('c', 'd'), name: '' }];
    expect(parseGmMessage({ t: 'book-shared', notes: [], pins: [], players })).toEqual({ t: 'book-shared', notes: [], pins: [], players: [{ id: BEN, name: 'Ben' }, { id: CY, name: 'Cy' }] });
    expect(parseGmMessage({ t: 'book-shared', notes: [], pins: [] })).toEqual({ t: 'book-shared', notes: [], pins: [] });
    expect(parseGmMessage({ t: 'book-shared', notes: [], pins: [], players: 'all' })).toEqual({ t: 'book-shared', notes: [], pins: [] });
  });

  it('is read whole where two players\' entries go by one id, and an author\'s own once', () => {
    const notes = [{ ...NOTE, who: 'p1', by: 'Ana' }, { ...NOTE, who: 'p2', by: 'Ben' }, { ...NOTE, who: 'p1', by: 'Ana', title: 'Again' }];
    const pins = [{ ...PIN, who: 'p1', by: 'Ana' }, { ...PIN, who: 'p2', by: 'Ben' }];
    expect(parseGmMessage({ t: 'book-shared', notes, pins })).toEqual({ t: 'book-shared', notes: notes.slice(0, 2), pins });
  });
});

describe('a stamped write', () => {
  it('reads as the write it is, its stamp beside it', () => {
    const body = { t: 'book-note-delete', id: ID, n: 12, by: '0a1b2c3d', on: 'abc~0' };
    expect(parsePlayerMessage(body)).toEqual({ t: 'book-note-delete', id: ID });
    expect(writeStamp(body)).toEqual({ by: '0a1b2c3d', n: 12, on: 'abc~0' });
    expect(writeStamp({ ...body, on: 7 })).toEqual({ by: '0a1b2c3d', n: 12 });
    expect(writeStamp({ ...body, by: 'mine' })).toBeNull();
    expect(writeStamp({ ...body, n: 1.5 })).toBeNull();
    expect(parseGmMessage({ t: 'book-taken', n: 12, by: '0a1b2c3d', outcome: 'later' })).toEqual({ t: 'book-taken', n: 12, by: '0a1b2c3d', outcome: 'later' });
    expect(parseGmMessage({ t: 'book-taken', n: 12, by: 7, outcome: 'taken' })).toBeNull();
    expect(parseGmMessage({ t: 'book-taken', n: 12, by: '0a1b2c3d', outcome: 'maybe' })).toBeNull();
  });

  it('is known by the device it was made on with what became of it, never by one before it, and the device that wrote longest ago is forgotten', () => {
    const device = (count: number): string => count.toString(16).padStart(8, '0');
    let taken: TakenWrites = [];
    for (let count = 0; count < 64; count += 1) taken = withWrite(taken, [device(count), 5, 'taken']);
    taken = withWrite(withWrite(taken, [device(0), 6, 'refused']), [device(99), 1, 'both']);
    // An answer that took long comes after the one to a later write.
    taken = withWrite(taken, [device(0), 4, 'taken']);
    expect([device(0), device(1), device(2), device(99)].map((by) => lastWriteOf(taken, by)?.slice(1))).toEqual([[6, 'refused'], undefined, [5, 'taken'], [1, 'both']]);
    expect(parseTakenWrites([...taken, ['x', 1, 'taken'], [device(3), -1, 'taken'], [device(3), 9, 'later'], null])).toEqual(taken);
    expect(parseTakenWrites('all')).toEqual([]);
  });

  it('fits a frame with the longest stamp wherever the page says it fits', () => {
    const write = (length: number): Parameters<typeof fitsPlayerFrame>[0] => ({ t: 'book-note', note: { id: ID, title: '', body: 'x'.repeat(length) } });
    const longest = Array.from({ length: MAX_PLAYER_FRAME }, (_, length) => length).filter((length) => fitsPlayerFrame(write(length))).at(-1) ?? 0;
    expect(JSON.stringify({ v: PROTOCOL_VERSION, t: 'send', body: { ...write(longest), by: 'ffffffff', n: 9_999_999, on: writeBase('who', { title: 'x' }) } }).length).toBeLessThanOrEqual(MAX_PLAYER_FRAME);
    expect(MAX_PLAYER_FRAME - longest).toBeLessThan(200);
  });
});

it('a character\'s sign, a quest\'s parent and a page\'s word on shared notes are read where they are well-formed', () => {
  const hero = { name: 'Mara', art: null, ring: null, resources: [] };
  expect(parseBookCharacter({ ...hero, who: '1a2b' })).toEqual({ ...hero, who: '1a2b' });
  expect(parseBookCharacter({ ...hero, who: 'atlas/tokens/mara.png' })).toEqual(hero);
  const quest = { id: ID, kind: 'side', state: 'open', title: 'The mill' };
  expect(parseBookQuest({ ...quest, parent: OTHER })?.parent).toBe(OTHER);
  expect(parseBookQuest({ ...quest, parent: ID })).not.toHaveProperty('parent');
  expect(parseBookParts({ shared: true })).toEqual({ t: 'book-parts', shared: true });
});
