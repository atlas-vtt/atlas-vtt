import { describe, expect, it } from 'vitest';
import { fold, matchedParts, matchesAll, searchOutline, searchWords, type Searchable } from '../../src/read/sideSearch';

/** An outline entry by its title, its depth and its page as shown. */
const entry = (title: string, depth: number, page: number): Searchable<string> => ({ item: title, depth, folded: [fold(title), String(page)] });

const OUTLINE = [
  entry('Chapter One: The Barrows', 0, 3),
  entry('Approach', 1, 4),
  entry('Crypt of the Wight', 1, 7),
  entry('Treasure', 2, 9),
  entry('Chapter Two: Mire', 0, 12),
  entry('Hag\'s Hut', 1, 14),
  entry('Épée of Dawn', 2, 15),
];

const shown = (words: string): string[] => searchOutline(OUTLINE, searchWords(words)).map((found) => `${'  '.repeat(found.depth)}${found.item}${found.match ? '' : ' (above)'}`);

describe('the side panel\'s search', () => {
  it('finds every word typed anywhere in an entry\'s texts, without regard to case or accents', () => {
    expect([
      matchesAll([fold('Crypt of the Wight')], searchWords('WIGHT crypt')),
      matchesAll([fold('Épée of Dawn')], searchWords('epee')),
      matchesAll([fold('Epee of Dawn')], searchWords('Épée')),
      matchesAll([fold('Crypt of the Wight'), '7'], searchWords('crypt 7')),
      matchesAll([fold('Crypt of the Wight'), '7'], searchWords('crypt hag')),
      searchWords('   '),
    ]).toEqual([true, true, true, true, false, []]);
  });

  it('shows a match in the outline under the entries above it, which do not match, and leaves out the rest', () => {
    expect(shown('treasure')).toEqual(['Chapter One: The Barrows (above)', '  Crypt of the Wight (above)', '    Treasure']);
    expect(shown('epee')).toEqual(['Chapter Two: Mire (above)', '  Hag\'s Hut (above)', '    Épée of Dawn']);
    // The entries under a match that do not match themselves are left out.
    expect(shown('chapter')).toEqual(['Chapter One: The Barrows', 'Chapter Two: Mire']);
  });

  it('finds an entry by its page as shown', () => {
    expect(shown('14')).toEqual(['Chapter Two: Mire (above)', '  Hag\'s Hut']);
  });

  it('finds nothing where a word is in no entry, and every entry where nothing is typed', () => {
    expect([shown('dragon'), shown('').length]).toEqual([[], OUTLINE.length]);
  });

  it('marks the letters a word was found in, accented or not', () => {
    expect(matchedParts('Épée of Dawn', searchWords('EPEE dawn'))).toEqual([
      { text: 'Épée', matched: true }, { text: ' of ', matched: false }, { text: 'Dawn', matched: true },
    ]);
  });

  it('searches an outline of 3,000 entries within a frame', () => {
    const big = Array.from({ length: 3000 }, (_, at) => entry(`${at % 50 === 0 ? 'Chapter' : 'Section'} ${at} of the Sunken Vault`, at % 50 === 0 ? 0 : 1, at));
    const times: number[] = [];
    let found = 0;
    // Each keystroke's search, the middle of five runs: a run the machine's other work held up says nothing of it.
    for (const typed of ['s', 'su', 'sun', 'sunk', 'sunken v', 'sunken va', '29', 'chapter 1']) {
      const runs: number[] = [];
      for (let run = 0; run < 5; run++) {
        const start = performance.now();
        found += searchOutline(big, searchWords(typed)).length;
        runs.push(performance.now() - start);
      }
      times.push(runs.sort((a, b) => a - b)[2] ?? Infinity);
    }
    expect([found > 0, Math.max(...times) < 16]).toEqual([true, true]);
  });
});
