import { beforeAll, describe, expect, it } from 'vitest';
import { drawInitials, initialsHue, type InitialsArt } from '../../src/scanJob/book/initialsArt';
import { initials } from '../../src/scanJob/book/initials';
import { standInCanvas } from '../support/letterCanvas';

describe('the initials of a name', () => {
  it('are one letter a word, three at most, small words passed over', () => {
    const names = ['Minotaur', 'Minotaur Wrecker', 'Young Red Dragon Wyrmling', 'Knight of the Realm', 'Will-o\'-the-Wisp', '  (elder) ooze ', 'The', '', 'Ritter von der Tann', 'BULL CENTAUR', '3-Headed Dog', 'ork', 'élan noir', '沼泽巨人'];
    expect(names.map(initials)).toEqual(['M', 'MW', 'YRD', 'KR', 'WW', 'EO', 'T', '', 'RT', 'BC', '3HD', 'O', 'ÉN', '沼']);
  });
});

describe('a token of initials', () => {
  beforeAll(standInCanvas);
  const drawn = async (art: Omit<InitialsArt, 'kind'>): Promise<string> => new TextDecoder().decode(await drawInitials({ kind: 'initials', ...art }, 500));

  it('has its letters in the middle of the picture, or of the ring\'s opening where Atlas names one', async () => {
    // The letters stand on their feet: their middle is a third of their height above.
    expect(await drawn({ letters: 'KR', seed: 'a' })).toBe('KR 500x500 at 250,331');
    expect(await drawn({ letters: 'KR', seed: 'a', opening: { x: 0.5, y: 0.4, radius: 0.25 } })).toBe('KR 500x500 at 250,240');
    expect(await drawn({ letters: '', seed: 'a' })).toMatch(/^\? /);
  });

  it('keeps one colour a statblock, another for its neighbour', () => {
    expect(initialsHue('at-9-320-60')).toBe(initialsHue('at-9-320-60'));
    expect(initialsHue('at-9-320-60')).not.toBe(initialsHue('at-9-320-400'));
  });
});
