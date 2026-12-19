import { describe, expect, it } from 'vitest';
import type { ReadStatblock } from '../../src/scanJob/scanJobTypes';
import { overScanned } from '../../src/teach/overScanned';
import type { FieldFix } from '../../src/textReader/teach/fixes/fixTypes';
import { fiveE } from '../scanJob/scanFixtures';

/** The step's reading of a statblock: its text a little inside the scan reader's printed box, values read otherwise. */
function taught(statblock: ReadStatblock, fields: ReadStatblock['fields']): ReadStatblock {
  return { ...statblock, id: `taught-${statblock.id}`, rect: [44, 80, 290, 390], fields: { ...statblock.fields, ...fields }, doubts: [] };
}

const fixOn = (statblock: ReadStatblock, key: string): FieldFix => ({ statblock: { parts: [{ page: statblock.page, rect: statblock.rect }] }, key, value: { kind: 'typed', text: '19' } });

describe('a teaching step over a scanned book the scan reader read', () => {
  const aboleth = fiveE(1, 'Aboleth');
  const goblin = fiveE(2, 'Goblin', {}, ['hp-unchecked']);
  const ogre = fiveE(3, 'Ogre');

  it('keeps every statblock the scan reader read with its values, and adds those the step found where it read none', () => {
    const found = { ...fiveE(5, 'Kraken'), id: 'taught-kraken' };
    const read = overScanned([taught(aboleth, { ac: 12, hp: 3 }), found], [aboleth, goblin], []);
    expect(read.map((statblock) => [statblock.id, statblock.fields.ac, statblock.fields.hp])).toEqual([['statblock-1', 17, 150], ['statblock-2', 17, 150], ['taught-kraken', 17, 150]]);
  });

  it('takes the step\'s reading of a fixed value where the scan reader doubted it, and on the statblock fixed the fix\'s own value as the step read it', () => {
    const steps = [taught(aboleth, { ac: 19, hp: 1 }), taught(goblin, { ac: 11, hp: 7 }), taught(ogre, { ac: 11, hp: 9 })];
    const read = overScanned(steps, [aboleth, goblin, ogre], [fixOn(aboleth, 'ac'), fixOn(aboleth, 'hp')]);
    expect(read.map((statblock) => [statblock.fields.ac, statblock.fields.hp])).toEqual([[19, 1], [17, 7], [17, 150]]);
    expect(read[1]?.doubts).toEqual([]);
  });

  it('drops the scan reader\'s doubt about a value the user fixed', () => {
    const doubted = fiveE(4, 'Ettin', {}, ['hp-unchecked']);
    expect(overScanned([taught(doubted, { hp: 3 })], [doubted], [fixOn(doubted, 'hp')])[0]).toMatchObject({ fields: { hp: 3 }, doubts: [] });
  });

  it('changes no value on "Right": the statblock confirmed keeps the scan reader\'s value and loses its doubt, the others keep theirs', () => {
    const doubtedAc = fiveE(4, 'Ettin', {}, ['ac-doubtful']);
    const confirm: FieldFix = { ...fixOn(doubtedAc, 'ac'), value: { kind: 'right' } };
    const read = overScanned([taught(doubtedAc, { ac: 99 }), taught(goblin, { ac: 88, hp: 7 })], [doubtedAc, goblin], [confirm, { ...fixOn(goblin, 'hp'), value: { kind: 'right' } }]);
    expect(read.map((statblock) => [statblock.fields.ac, statblock.fields.hp, statblock.doubts.length])).toEqual([[17, 150, 0], [17, 150, 0]]);
  });

  it('keeps a value confirmed "Right" on one statblock when the same field is fixed on another', () => {
    const doubtedAc = fiveE(4, 'Ettin', {}, ['ac-doubtful']);
    const confirm: FieldFix = { ...fixOn(doubtedAc, 'ac'), value: { kind: 'right' } };
    const read = overScanned([taught(doubtedAc, { ac: 99 }), taught(aboleth, { ac: 19 })], [doubtedAc, aboleth], [confirm, fixOn(aboleth, 'ac')]);
    expect(read.map((statblock) => [statblock.fields.ac, statblock.doubts.length])).toEqual([[17, 0], [19, 0]]);
  });

  it('leaves a fixed statblock the step did not find as the scan reader read it', () => {
    expect(overScanned([], [aboleth], [fixOn(aboleth, 'ac')])).toEqual([aboleth]);
  });
});
