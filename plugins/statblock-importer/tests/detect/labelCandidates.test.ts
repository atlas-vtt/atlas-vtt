import { describe, expect, it } from 'vitest';
import { besideWords, leadLabels, styledRuns } from '../../src/detect/labelCandidates';
import { FACES, LineBook } from '../support/bookLines';

describe('label candidates', () => {
  it('finds styled runs and leading colon labels, never an entry name or emphasis', () => {
    const book = new LineBook()
      .line(['Difficulty:', FACES.label], [' 12 | ', FACES.body], ['HP:', FACES.label], [' 4', FACES.body])
      .line(['Multiattack.', FACES.entry], [' It makes two attacks.', FACES.body])
      .line(['them are ', FACES.body], ['impaired', FACES.entry], ['.', FACES.body])
      .line(['Speed: 30 ft.', FACES.body]);
    const [stat, entry, emphasis, plain] = book.lines;
    expect(stat && styledRuns(stat).map((run) => run.key)).toEqual(['difficulty', 'hp']);
    expect(entry && leadLabels(entry)).toEqual([]);
    expect(emphasis && leadLabels(emphasis)).toEqual([]);
    expect(plain && leadLabels(plain)).toEqual(['speed']);
  });

  it('finds words beside numbers on either side, glued capitals included', () => {
    expect(besideWords('12 HP, 1 Armor, 14 STR, bite (d10)')).toEqual(expect.arrayContaining(['hp', 'armor', 'str']));
    expect(besideWords('16HP, 11STR, 15DEX')).toEqual(expect.arrayContaining(['hp', 'str', 'dex']));
    expect(besideWords('AC 13 HD 3')).toEqual(expect.arrayContaining(['ac', 'hd']));
    expect(besideWords('deals 4 damage to 2 targets')).toEqual(['targets']);
    expect(besideWords('it deals 4 damage')).toEqual([]);
  });
});
