import type { NotePatch } from '../../../../src/app/statblocks/notes/patchTypes';
import { patchValues } from '../../../../src/app/statblocks/notes/patchValues';
import { patched, readAsObsidian, set } from './patchTestKit';

const VALUES = {
  statblock: true,
  name: 'Goblin',
  hp: 7,
  actions: [{ name: 'Scimitar', desc: 'Slash' }, { name: 'Bow', desc: 'Shoot' }],
};

const NOTE = [
  '---',
  'statblock: true',
  'name: Goblin',
  'hp: 7',
  'actions:',
  '  - name: Scimitar',
  '    desc: Slash',
  '  - name: Bow',
  '    desc: Shoot',
  '---',
  '',
].join('\n');

const PATCHES: NotePatch[] = [
  set(['hp'], 7, 9),
  set(['name'], 'Orc', 'Ogre'),
  set(['actions', 1, 'desc'], 'Shoot', 'Shoot twice'),
  { op: 'insert', list: 'actions', after: null, item: { name: 'Bite', desc: 'Chomp' } },
  { op: 'delete', path: ['statblock'], base: true },
];

describe('patchValues', () => {
  it('ends where the note patcher ends with the same patches, conflicts included', () => {
    const inMemory = patchValues(VALUES, PATCHES);
    const inNote = patched(NOTE, PATCHES);
    expect(inMemory.values).toEqual(readAsObsidian(inNote.text));
    expect(inMemory.conflicts).toEqual([set(['name'], 'Orc', 'Ogre')]);
    expect(inMemory.applied).toEqual(inNote.applied);
  });

  it('leaves the values it was given as they were', () => {
    const given = structuredClone(VALUES);
    const result = patchValues(given, PATCHES);
    expect(given).toEqual(VALUES);
    expect(result.values).not.toBe(given);
  });

  it('hands back the same values when every patch already holds', () => {
    const result = patchValues(VALUES, [set(['hp'], 5, 7)]);
    expect(result.values).toBe(VALUES);
    expect(result.applied).toEqual([set(['hp'], 5, 7)]);
  });
});
