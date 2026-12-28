import { describe, expect, it } from 'vitest';
import { sharedIn } from '../../../src/app/campaigns/playerNotes/sharedTexts';
import type { BookNote, BookPin } from '../../../src/app/online/protocol/index';

const note = (id: string, at: number, more: Partial<BookNote> = {}): BookNote => ({ id, title: id, body: 'Text', at, ...more });
const pin = (id: string, more: Partial<BookPin> = {}): BookPin => ({ id, x: 0, y: 0, kind: 'danger', title: id, body: '', ...more });

const BEN = 'benbenbenbenbenbenbe';
const CY = 'cycycycycycycycycycy';
const GONE = 'gonegonegonegonegone';
const OTHERS = [{ id: BEN, name: 'Ben' }, { id: CY, name: 'Cy' }];

describe('what a player shares with their GM', () => {
  it('is what they share with the GM or everyone, the last written note first, then pins; nothing that is theirs alone', () => {
    const book = { notes: [note('secret', 9), note('old', 1, { shared: 'gm' }), note('new', 5, { shared: 'all' })], pins: [pin('hidden cache'), pin('bridge', { shared: 'gm' })] };
    expect(sharedIn(book, () => undefined, OTHERS).map(({ id, readers }) => [id, readers])).toEqual([['new', 'all'], ['old', []], ['bridge', []]]);
  });

  it('holds what is shared with the GM and players by name, saying who else reads it, and nothing shared with players alone', () => {
    const book = { notes: [note('to Ben', 3, { shared: [BEN] }), note('with Ben', 2, { shared: ['gm', BEN, CY] })], pins: [pin('to Cy', { shared: [CY] }), pin('with Cy', { shared: ['gm', CY] })] };
    expect(sharedIn(book, () => undefined, OTHERS).map(({ id, readers }) => [id, readers])).toEqual([['with Ben', ['Ben', 'Cy']], ['with Cy', ['Cy']]]);
  });

  it('names nobody for a reader who is no player of the campaign any more', () => {
    expect(sharedIn({ notes: [note('n', 1, { shared: ['gm', BEN, GONE] })], pins: [] }, () => undefined, OTHERS)[0]?.readers).toEqual(['Ben']);
  });

  it('names the quest a note is on', () => {
    expect(sharedIn({ notes: [note('n', 1, { title: '', quest: 'q1', shared: 'gm' })], pins: [] }, (id) => (id === 'q1' ? 'The crown' : undefined), OTHERS)[0]).toMatchObject({ title: '', quest: 'The crown' });
  });

  it('says which folder a note lies in and where it stands in the player\'s own order, one never moved after the others', () => {
    const book = { notes: [note('loose', 1, { shared: 'gm' }), note('second', 2, { shared: 'gm', place: 1, folder: 'People' }), note('first', 3, { shared: 'gm', place: 0 })], pins: [] };
    const found = sharedIn(book, () => undefined, OTHERS);
    expect([...found].sort((a, b) => (a.place ?? 0) - (b.place ?? 0)).map(({ id, folder }) => [id, folder])).toEqual([['first', undefined], ['second', 'People'], ['loose', undefined]]);
  });
});
