import { describe, expect, it } from 'vitest';
import { includedCount, type BookDraft } from '../../src/scanJob/book/bookDraft';
import { draftReducer } from '../../src/scanJob/book/draftReducer';
import { bookPdf, fiveE, tickedDraftOf } from './scanFixtures';

const CHOICE = { templateId: 'builtin:5e-2024-monster', createMode: 'with', folder: 'Deep Dwellers' } as const;

function book(): BookDraft {
  return tickedDraftOf(bookPdf('abc', 'Deep Dwellers.pdf', 9), [fiveE(1, 'Aboleth'), fiveE(4, 'Goblin'), fiveE(7, 'Ogre')], CHOICE);
}

describe('ticking every statblock of a book', () => {
  it('unticks every one, ticks every one again, and leaves a book as it is where all are already so', () => {
    const partly = draftReducer(book(), { type: 'toggle', id: 'statblock-4' });
    expect(includedCount(partly)).toBe(2);
    const none = draftReducer(partly, { type: 'tickAll', included: false });
    expect(none.statblocks.map((statblock) => statblock.included)).toEqual([false, false, false]);
    const all = draftReducer(none, { type: 'tickAll', included: true });
    expect(all.statblocks.map((statblock) => statblock.included)).toEqual([true, true, true]);
    expect(draftReducer(all, { type: 'tickAll', included: true })).toBe(all);
    expect(draftReducer(none, { type: 'tickAll', included: false })).toBe(none);
  });

  it('keeps every other part of a statblock', () => {
    const withArt = draftReducer(book(), { type: 'setArt', id: 'statblock-1', art: { kind: 'vault', path: 'Art/aboleth.png' } });
    const none = draftReducer(withArt, { type: 'tickAll', included: false });
    expect(none.statblocks[0]).toEqual({ ...withArt.statblocks[0], included: false });
  });
});
