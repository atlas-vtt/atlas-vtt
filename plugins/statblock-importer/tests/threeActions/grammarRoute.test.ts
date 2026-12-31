import { beforeAll, describe, expect, it, vi } from 'vitest';
import { CREATURE_TEMPLATE } from '../../src/textReader/threeActions/readThreeActions';
import { makeTextBook } from '../fixtures/pdf/makeTextBook';
import { acts, boxAll, go, read, statblock, values } from '../ownSchema/flowSupport';
import { openedBook } from '../ownSchema/ownBookSupport';

/** A book of the three-action grammar in a layout nobody knows, open on the real extraction. */

beforeAll(() => {
  vi.stubGlobal('window', globalThis);
});

async function book() {
  const { bytes, drawn } = await makeTextBook({ fonts: { name: 'Quill-Bold', body: 'Quill-Regular', label: 'Quill-Bold' }, nameSize: 12, bodySize: 9, nameColour: { r: 0, g: 0, b: 0 } }, ['Marsh Lurker', 'Reed Witch', 'Fen Ox'].map((name, n) => ({
    name: `${name} CREATURE ${n + 1}`,
    lines: [
      'SMALL BEAST', { label: 'Perception', text: `+${7 + n}; darkvision` }, { label: 'Skills', text: `Athletics +${8 + n}` }, { label: 'AC', text: `${16 + n}; Fort +5, Ref +7, Will +6` }, { label: 'HP', text: `${20 + n}` },
      { label: 'Speed', text: '25 feet' }, { label: 'Melee', text: 'claw +9 (agile), Damage 1d6+2 slashing' },
    ],
  })));
  const own = await openedBook(bytes);
  await boxAll(own, drawn);
  return own;
}

describe('a book of a grammar the reader knows, in a layout it does not', () => {
  it('is read into the grammar\u2019s own template with nothing made of the book, and a word pointed at or typed stays the one statblock\u2019s', async () => {
    const own = await book();
    const { templateId, schema } = own.draft();
    expect([templateId, schema]).toEqual([CREATURE_TEMPLATE, undefined]);
    expect([values(own, 'name'), values(own, 'level'), values(own, 'hp')]).toEqual([['Marsh Lurker', 'Reed Witch', 'Fen Ox'], [1, 2, 3], [20, 21, 22]]);
    expect(statblock(own, 0).fields.strikes).toEqual([{ name: 'claw', type: 'Melee', bonus: '+9', traits: ['agile'], damage: '1d6+2 slashing' }]);
    acts(own).edited(statblock(own, 0), { ...statblock(own, 0).fields, hp: 99 });
    await read(own);
    expect(values(own, 'hp')).toEqual([99, 21, 22]);
    await go(own, 'undo');
    expect(values(own, 'hp')).toEqual([20, 21, 22]);
  });

  it('asks only about what is not there though every creature has it', async () => {
    const own = await book();
    expect(own.draft().statblocks.map(({ doubts }) => doubts.map(({ flag }) => flag))).toEqual([['field-check:attributes'], ['field-check:attributes'], ['field-check:attributes']]);
    expect(own.extraction.store.getState().teach.state.unsure).toEqual([]);
  });
});
