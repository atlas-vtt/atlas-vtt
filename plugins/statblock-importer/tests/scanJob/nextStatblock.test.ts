import { describe, expect, it } from 'vitest';
import { draftOf, type BookDraft } from '../../src/scanJob/book/bookDraft';
import { draftReducer } from '../../src/scanJob/book/draftReducer';
import { nextStatblock, type ReadingPlace } from '../../src/scanJob/book/nextStatblock';
import { bookPdf, fiveE } from './scanFixtures';

const CHOICE = { templateId: 'builtin:5e-2024-monster', createMode: 'with', folder: 'Deep Dwellers' } as const;
const PDF = bookPdf('abc', 'Deep Dwellers.pdf', 12);

/** Two statblocks on page 6, one on page 8 and one on page 10; nothing before page 6. */
function book(): BookDraft {
  return draftOf(PDF, [
    { ...fiveE(1, 'Aboleth'), page: 6 },
    { ...fiveE(2, 'Goblin', {}, ['hp-unchecked']), page: 6 },
    { ...fiveE(3, 'Ogre'), page: 8 },
    { ...fiveE(4, 'Troll', {}, ['hp-unchecked']), page: 10 },
  ], CHOICE);
}

const single = (page: number, shown: string | null = null): ReadingPlace => ({ page, layout: 'single', firstPagePaired: false, shown });

describe('Next statblock', () => {
  it('turns from a page before the first statblock to the first', () => {
    expect(nextStatblock(book(), single(0))).toEqual({ page: 6, statblockId: 'statblock-1' });
    expect(nextStatblock(book(), { page: 3, layout: 'spread', firstPagePaired: false, shown: null })).toEqual({ page: 6, statblockId: 'statblock-1' });
  });

  it('goes from the statblock shown to the next on its page, then to the next page', () => {
    expect(nextStatblock(book(), single(6, 'statblock-1'))?.statblockId).toBe('statblock-2');
    expect(nextStatblock(book(), single(6, 'statblock-2'))).toEqual({ page: 8, statblockId: 'statblock-3' });
  });

  it('is the first in view while none is open, or the one open is on other pages', () => {
    expect(nextStatblock(book(), single(6))?.statblockId).toBe('statblock-1');
    expect(nextStatblock(book(), single(8, 'statblock-1'))?.statblockId).toBe('statblock-3');
  });

  it('goes round from the last statblock to the first', () => {
    expect(nextStatblock(book(), single(10, 'statblock-4'))?.statblockId).toBe('statblock-1');
    expect(nextStatblock(book(), single(11))?.statblockId).toBe('statblock-1');
  });

  it('counts unticked statblocks too', () => {
    const unticked = draftReducer(book(), { type: 'toggle', id: 'statblock-2' });
    expect(nextStatblock(unticked, single(6, 'statblock-1'))?.statblockId).toBe('statblock-2');
  });

  it('finds nothing in a book without statblocks', () => {
    expect(nextStatblock(draftOf(PDF, [], CHOICE), single(0))).toBeNull();
  });
});
