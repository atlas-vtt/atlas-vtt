import { describe, expect, it } from 'vitest';
import { MAX_SAVED_BOOK_BYTES, parseSavedBook, type NoteLinks, type SavedMessage } from '../../../../src/app/online/protocol/index.ts';
import type { LinkedNoteMessage } from '../../../../src/app/online/gm/book/NoteLinks.ts';
import { notesStillReached, savedBookOf, type BuiltBook } from '../../../../src/app/online/gm/savedBooks/savedBookOf.ts';

const id = (n: number): string => n.toString(16).padStart(24, '0');
const BOOK: SavedMessage = { t: 'book', book: { character: null, worldMap: null, items: [], notes: [], pins: [], quests: [], purse: [], slots: { hidden: [], own: [] }, equipped: [] } } as unknown as SavedMessage;
const note = (n: number, body: string, links: number[] = []): LinkedNoteMessage => ({ t: 'linked-note', id: id(n), note: { title: `Note ${n}`, body, ...(links.length > 0 && { links: links.map((to) => ({ target: `T${to}`, id: id(to) })) }) } });
const built = (links: NoteLinks = {}): BuiltBook => ({ messages: [BOOK, { t: 'book-links', links }], found: [], links });
const bytes = (text: string): number => new TextEncoder().encode(text).byteLength;

describe('a saved book', () => {
  it('holds the notes its links open, nearest first, and leaves whole notes out from the far end where it is full', () => {
    const big = 'ä'.repeat(300_000);
    const notes = [note(1, big), note(2, big), note(3, 'short'), note(4, big)];
    const saved = savedBookOf(built(), notes);
    expect(saved?.notes.map((kept) => kept.id)).toEqual([id(1), id(2), id(3)]);
    expect(bytes(saved?.text ?? '')).toBeLessThanOrEqual(MAX_SAVED_BOOK_BYTES);
    expect((JSON.parse(saved?.text ?? '{}') as { messages: { t: string }[] }).messages.map(({ t }) => t)).toEqual(['book', 'book-links', 'linked-note', 'linked-note', 'linked-note']);
  });

  it('is saved to the byte as the server counts it', () => {
    const saved = savedBookOf(built(), [note(1, 'x')]);
    const empty = savedBookOf(built(), []);
    const room = MAX_SAVED_BOOK_BYTES - bytes(empty?.text ?? '') - 1;
    const exact = note(2, '');
    const fill = 'y'.repeat(room - bytes(JSON.stringify(exact)));
    expect(bytes(savedBookOf(built(), [note(2, fill)])?.text ?? '')).toBe(MAX_SAVED_BOOK_BYTES);
    expect(savedBookOf(built(), [note(2, `${fill}y`)])?.notes).toEqual([]);
    expect(saved?.notes).toHaveLength(1);
    expect(parseSavedBook(saved?.book)?.messages.map(({ t }) => t)).toEqual(['book', 'book-links', 'linked-note']);
  });

  it('is none where what it holds besides its notes is too large', () => {
    const huge = { ...built(), found: [{ id: id(9), at: 0, who: 'x', name: 'x', kind: 'found', title: 'x', body: 'z'.repeat(MAX_SAVED_BOOK_BYTES) }] } as unknown as BuiltBook;
    expect(savedBookOf(huge, [])).toBeNull();
  });

  it('keeps, with no time to read, the notes it held that its links still lead to, by way of each other', () => {
    const held = [note(1, 'one', [2]), note(2, 'two'), note(3, 'three')];
    expect(notesStillReached({ sheet: [{ target: 'A', id: id(1) }] }, held).map((kept) => kept.id)).toEqual([id(1), id(2)]);
    expect(notesStillReached({ items: [{ target: 'C', id: id(3) }] }, held).map((kept) => kept.id)).toEqual([id(3)]);
    expect(notesStillReached({}, held)).toEqual([]);
  });
});
