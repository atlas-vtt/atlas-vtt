import { describe, expect, it } from 'vitest';
import { cutText } from '../../src/textReader/fill/valueCut';
import { fixCut } from '../../src/textReader/teach/fixes/fixPatterns';

describe('a value window', () => {
  it('takes the text after its opening words up to its closing mark, and of a number the number it starts with', () => {
    expect(cutText('Guard 13 (woven reeds)', { before: 'Guard ', after: '(' }, 'number')).toBe('13');
    expect(cutText('Guard 12', { before: 'Guard ', after: '(' }, 'number')).toBe('12');
    expect(cutText('3rd circle', { before: '', after: '' }, 'number')).toBe('3');
    expect(cutText('4d8 (21)', { before: '', after: ' (' }, 'number')).toBeNull();
    expect(cutText('Small marsh spirit', { before: '', after: ' ' }, 'text')).toBe('Small');
    expect(cutText('Vigour 14', { before: 'Guard ', after: '' }, 'number')).toBeNull();
  });

  it('takes a number out of a line of several values, whatever number of another field stands after its closing mark', () => {
    expect(cutText('Initiative: +2 | Armor Class: 15', { before: 'Initiative: ', after: ' |' }, 'number')).toBe('+2');
    expect(cutText('Guard 13 (woven reeds), HP 22', { before: 'Guard ', after: ' (' }, 'number')).toBe('13');
    expect(cutText('1 (XP 200; PB +2)', { before: '', after: '(' }, 'rating')).toBe('1');
    expect(cutText('4d8 (21), speed 30', { before: '(', after: ')' }, 'number')).toBe('21');
    expect(cutText('12 (5d6), speed 30', { before: '', after: '(' }, 'number')).toBe('12');
  });

  it('reads a number in a bracket only after dice and where it is a whole number and nothing else, and never a number kept with a note giving another value', () => {
    const bracket = { before: '(', after: ')' };
    expect(cutText('4d8 (21)', bracket, 'number')).toBe('21');
    expect(cutText('4d8 + 4 (25)', bracket, 'number')).toBe('25');
    expect(cutText('7 (10 in lair)', bracket, 'number')).toBeNull();
    expect(cutText('4d8 (21 in lair)', bracket, 'number')).toBeNull();
    expect(cutText('7 (10 in lair)', { before: '(', after: '' }, 'number')).toBeNull();
    expect(cutText('22 (27 in its lair)', { before: '', after: '(' }, 'number')).toBeNull();
    expect(cutText('12 (5d6)', { before: '', after: '(' }, 'number')).toBe('12');
  });
});

describe('the window a fix is read through', () => {
  it('keeps the words before a value where the kind\'s other statblocks print them too, and falls back to the marks before it where they are this one\'s own', () => {
    expect(fixCut('Guard 13 (woven reeds)', '13', ['Guard 9 (bark)', 'Guard 12'], 'number')).toEqual({ before: 'Guard ', after: '(' });
    expect(fixCut('Fen Wisp (lesser) 40(6)', '40', ['Bog Hag (greater) 35(5)', 'Mire Toad (lesser) 12(2)'], 'number')).toEqual({ before: ') ', after: '(' });
  });

  it('takes a sibling statblock given as several lines as fitting where one of its lines does', () => {
    const lines = [['Fen Wisp', 'Pace 4 Guard 9'], ['Bog Hag', 'Pace 6 Guard 12']];
    expect(fixCut('Pace 5 Guard 13', '13', lines, 'number', 13)).toEqual({ before: 'Guard ', after: '' });
  });

  it('makes the window around the value where it stands, not around one alike before it, and none where it stands twice and where is not known', () => {
    expect(fixCut('15, 15', '15', [], 'number', 4)).toEqual({ before: ', ', after: '' });
    expect(fixCut('15, 15', '15', [], 'number', 0)).toEqual({ before: '', after: ',' });
    expect(fixCut('15, 15', '15', [], 'number')).toBeNull();
    expect(fixCut('15, 15', '15', [], 'number', 3)).toBeNull();
    // "a, " opens first on the second 15, which is not the one shown.
    expect(fixCut('15 a, 15 a, 15 a', '15', [], 'number', 12)).toBeNull();
  });

  it('finds no window where the value is the whole text, or where nothing around it recurs', () => {
    expect(fixCut('13', '13', ['9'], 'number')).toBeNull();
    expect(fixCut('Fen Wisp 13', '13', ['Bog Hag', 'Mire Toad'], 'number')).toBeNull();
  });
});
