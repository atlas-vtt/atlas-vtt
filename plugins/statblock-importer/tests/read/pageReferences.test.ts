import { describe, expect, it } from 'vitest';
import { pageReferences, type TextLine } from '../../src/read/pageReferences';

/** The page references in a page's text, and the numbers that are none. */

const lines = (...texts: string[]): TextLine[] => {
  let first = 0;
  return texts.map((text) => {
    const line = { text, first };
    first += text.length;
    return line;
  });
};
const numbers = (...texts: string[]): number[] => pageReferences(lines(...texts)).map((reference) => reference.number);
const pressed = (text: string): string[] => pageReferences(lines(text)).map((reference) => text.slice(reference.from, reference.to));

describe('page references in the text', () => {
  it('finds a page word before a number, a range, a list, and one broken across lines after a word that leads to it, not a table\'s number', () => {
    expect([numbers('see page 127.'), numbers('(p. 43)'), numbers('pp. 12–14'), numbers('pages 88 and 91'), numbers('p. 43, 47 or 50'), numbers('described on page', '62 below'), numbers('slayers (see page', '59)'), numbers('A diary with seven missing pages', '86 A rusty key'), numbers('PG. 9')]).toEqual([[127], [43], [12, 14], [88, 91], [43, 47, 50], [62], [59], [], [9]]);
  });

  it('makes the page word with the first number pressable, and each further number alone', () => {
    expect(pressed('see pages 88 and 91 for more')).toEqual(['pages 88', '91']);
  });

  it('leaves a page of another book named just before it', () => {
    expect([numbers('see the Player’s Guide (pg. 74).'), numbers('in the Monster Manual, page 12'), numbers('the Dungeon Seeds chapter (pg. 32)')]).toEqual([[], [], [32]]);
  });

  it('never takes feet, gold, dice, years, hit points or ordinals for pages', () => {
    expect(numbers('30 feet away', '250 gp', '2d6+3', 'in 1492', 'HP. 12', 'step. 4', 'the 3rd page', 'page 12th', 'page 3.5', '12 pages long', 'Pages', 'p.')).toEqual([]);
  });
});
