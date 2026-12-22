import { describe, expect, it } from 'vitest';
import {
  fitsPlayerFrame, MAX_NOTE_FOLDER, MAX_PLAYER_FRAME, parseBookCharacter, parseBookNote, parseBookParts, parseBookQuest, parseGmMessage, parsePlayerMessage, PROTOCOL_VERSION, writeNumber,
} from '../../../../src/app/online/protocol/index.ts';

const ID = 'a'.repeat(24);
const OTHER = 'b'.repeat(24);
const NOTE = { id: ID, title: 'The ford', body: 'Deep', at: 5 };
const PIN = { id: ID, x: 0.5, y: 0.25, kind: 'danger', title: 'Mill', body: '' };

describe('a note as the GM keeps it', () => {
  it('reads its folder, place and share, and one that does not read is none', () => {
    expect(parseBookNote({ ...NOTE, folder: 'People', place: 3, shared: 'all' })).toEqual({ ...NOTE, folder: 'People', place: 3, shared: 'all' });
    expect(parseBookNote({ ...NOTE, folder: 'x'.repeat(MAX_NOTE_FOLDER + 1), place: -1, shared: 'world' })).toEqual(NOTE);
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
  });
});

describe('what others share', () => {
  it('is read with whose it is, an entry the page cannot read left out', () => {
    const notes = [{ ...NOTE, who: 'p1', by: 'Ana' }, { ...NOTE, id: OTHER }];
    const pins = [{ ...PIN, who: 'p1', by: 'Ana', shared: 'all' }, { ...PIN, id: OTHER, who: 'p1', by: 'Ana', x: 4 }];
    expect(parseGmMessage({ t: 'book-shared', notes, pins })).toEqual({ t: 'book-shared', notes: [{ ...NOTE, who: 'p1', by: 'Ana' }], pins: [{ ...PIN, who: 'p1', by: 'Ana' }] });
    expect(parseGmMessage({ t: 'book-shared', notes: 'all' })).toBeNull();
  });
});

describe('a numbered write', () => {
  it('reads as the write it is, its number beside it', () => {
    const body = { t: 'book-note-delete', id: ID, n: 12 };
    expect(parsePlayerMessage(body)).toEqual({ t: 'book-note-delete', id: ID });
    expect(writeNumber(body)).toBe(12);
    expect(writeNumber({ ...body, n: 1.5 })).toBeNull();
    expect(parseGmMessage({ t: 'book-taken', n: 12, outcome: 'later' })).toEqual({ t: 'book-taken', n: 12, outcome: 'later' });
    expect(parseGmMessage({ t: 'book-taken', n: 12, outcome: 'maybe' })).toBeNull();
  });

  it('fits a frame with the highest number wherever the page says it fits', () => {
    const write = (length: number): Parameters<typeof fitsPlayerFrame>[0] => ({ t: 'book-note', note: { id: ID, title: '', body: 'x'.repeat(length) } });
    const longest = Array.from({ length: MAX_PLAYER_FRAME }, (_, length) => length).filter((length) => fitsPlayerFrame(write(length))).at(-1) ?? 0;
    expect(JSON.stringify({ v: PROTOCOL_VERSION, t: 'send', body: { ...write(longest), n: 9_999_999 } }).length).toBe(MAX_PLAYER_FRAME);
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
