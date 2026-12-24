import { describe, expect, it } from 'vitest';
import { splitNamePrefixes } from '../../src/textReader/align/namePrefixes';

describe('splitNamePrefixes', () => {
  it('drops a list number the kind sets before several names, also from headings no record holds', () => {
    const names = ['1.Marsh Hag', 'Cave Bear'];
    expect(splitNamePrefixes(names, ['1.Marsh Hag', '2. Bog Witch', 'Cave Bear'])).toEqual([
      { name: 'Marsh Hag', count: null },
      { name: 'Cave Bear', count: null },
    ]);
  });

  it('splits a count or dice expression off several names as their count', () => {
    const names = ['3 wolves', 'd4 hired blades', '2d6+1 rats', 'Lone Ogre'];
    expect(splitNamePrefixes(names, names)).toEqual([
      { name: 'Wolves', count: '3' },
      { name: 'Hired blades', count: 'd4' },
      { name: 'Rats', count: '2d6+1' },
      { name: 'Lone Ogre', count: null },
    ]);
  });

  it('keeps a number in the one name of its kind that carries it', () => {
    const names = ['7 Sisters', 'Goblin', '1. Orc'];
    expect(splitNamePrefixes(names, names)).toEqual([
      { name: '7 Sisters', count: null },
      { name: 'Goblin', count: null },
      { name: '1. Orc', count: null },
    ]);
  });
});
