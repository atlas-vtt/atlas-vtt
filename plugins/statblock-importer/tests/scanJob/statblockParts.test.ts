import { describe, expect, it } from 'vitest';
import { draftOf } from '../../src/scanJob/book/bookDraft';
import { partsOn } from '../../src/scanJob/book/statblockParts';
import { bookPdf, fiveE } from './scanFixtures';

describe('the parts of a statblock on a page', () => {
  it('numbers each part of a statblock set in several, on the page each is on, and none of one set in one', () => {
    const split = { ...fiveE(2, 'Split'), continuation: [320, 72, 580, 200] as const, furtherParts: [{ page: 3, rect: [36, 72, 300, 150] as const }] };
    const draft = draftOf(bookPdf('abc', 'Book.pdf', 9), [split, fiveE(3, 'Whole')], { templateId: null, createMode: 'with', folder: 'Book' });
    expect(partsOn(draft.statblocks, 2).map((part) => [part.statblock.fields.name, part.number, part.main, part.rect])).toEqual([
      ['Split', 1, true, [36, 72, 300, 400]],
      ['Split', 2, false, [320, 72, 580, 200]],
    ]);
    expect(partsOn(draft.statblocks, 3).map((part) => [part.statblock.fields.name, part.number, part.main])).toEqual([['Split', 3, false], ['Whole', null, true]]);
  });
});
