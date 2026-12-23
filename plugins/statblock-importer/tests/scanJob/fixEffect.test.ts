import { describe, expect, it } from 'vitest';
import type { Rect } from '../../src/geometry/rect';
import { draftOf, type BookDraft } from '../../src/scanJob/book/bookDraft';
import { draftReducer } from '../../src/scanJob/book/draftReducer';
import { fixEffect } from '../../src/scanJob/book/fixEffect';
import type { ReadStatblock, StatblockFields } from '../../src/scanJob/scanJobTypes';
import { bookPdf } from './scanFixtures';

const LEFT: Rect = [40, 60, 290, 400];
const read = (id: string, page: number, fields: StatblockFields): ReadStatblock => ({ id, page, rect: LEFT, fields, doubts: [] });

function book(): BookDraft {
  return draftOf(bookPdf('d'.repeat(64), 'Bestiary.pdf', 10), [
    read('a', 1, { name: 'Goblin', speed: '30 ft.' }),
    read('b', 2, { name: 'Ogre', speed: '40 ft.' }),
    read('c', 3, { name: 'Bat', speed: '5 ft.' }),
    read('d', 4, { name: 'Wolf', speed: '40 ft.' }),
  ], { templateId: null, createMode: 'with', folder: 'Bestiary' });
}

describe('what a step of teaching did to one field', () => {
  it('names the statblocks whose value changed, and those the user changed or confirmed that kept theirs while the reading changed', () => {
    const before = draftReducer(book(), { type: 'setField', id: 'c', key: 'speed', value: '5 ft., fly 30 ft.' });
    const reading = [
      read('x', 1, { name: 'Goblin', speed: '30 ft., climb 30 ft.' }),
      read('y', 2, { name: 'Ogre', speed: '40 ft., swim 10 ft.' }),
      read('z', 3, { name: 'Bat', speed: '5 ft., fly 25 ft.' }),
      read('w', 4, { name: 'Wolf', speed: '40 ft.' }),
    ];
    const after = draftReducer(before, { type: 'teach', statblocks: reading, template: null, pins: [{ statblock: { parts: [{ page: 2, rect: LEFT }] }, key: 'speed' }] });
    expect(fixEffect(before, after, 'speed')).toEqual({ changed: ['a'], kept: ['b', 'c'] });
    expect(fixEffect(after, after, 'speed')).toEqual({ changed: [], kept: [] });
  });
});
