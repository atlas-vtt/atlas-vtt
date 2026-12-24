import { describe, expect, it } from 'vitest';
import { sharedIn } from '../../../src/app/campaigns/playerNotes/sharedWithGm';
import type { BookNote, BookPin } from '../../../src/app/online/protocol/index';

const note = (id: string, at: number, more: Partial<BookNote> = {}): BookNote => ({ id, title: id, body: 'Text', at, ...more });
const pin = (id: string, more: Partial<BookPin> = {}): BookPin => ({ id, x: 0, y: 0, kind: 'danger', title: id, body: '', ...more });

describe('what a player shares with their GM', () => {
  it('is what they share with the GM or everyone, the last written note first, then pins; nothing that is theirs alone', () => {
    const book = { notes: [note('secret', 9), note('old', 1, { shared: 'gm' }), note('new', 5, { shared: 'all' })], pins: [pin('hidden cache'), pin('bridge', { shared: 'gm' })] };
    expect(sharedIn(book, () => undefined).map(({ id, shared }) => [id, shared])).toEqual([['new', 'all'], ['old', 'gm'], ['bridge', 'gm']]);
  });

  it('names the quest a note is on', () => {
    expect(sharedIn({ notes: [note('n', 1, { title: '', quest: 'q1', shared: 'gm' })], pins: [] }, (id) => (id === 'q1' ? 'The crown' : undefined))[0]).toMatchObject({ title: '', quest: 'The crown' });
  });
});
