import { describe, expect, it } from 'vitest';
import { bestMatch, fold, matchedParts, matchesAll, searchOutline, searchWords, type Searchable } from '../../src/read/sideSearch';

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

  it('finds a word only where a word of the text starts with it, never inside one', () => {
    expect([
      matchesAll([fold('Crypt of the Wight')], searchWords('ight')),
      matchesAll([fold('Crypt of the Wight')], searchWords('wig cry')),
      matchesAll([fold('Page 14')], searchWords('4')),
      matchesAll([fold('Page 14')], searchWords('14')),
      matchesAll([fold('Section 7.2 Wells')], searchWords('7.2')),
      shown('ure'),
      shown('trea'),
    ]).toEqual([false, true, false, true, true, [], ['Chapter One: The Barrows (above)', '  Crypt of the Wight (above)', '    Treasure']]);
  });

  it('folds ligatures and curly apostrophes as the book search does', () => {
    const partial = matchedParts('The \ufb01re giant', searchWords('f')).filter((part) => part.matched).map((part) => part.text);
    const beforeIntoFi = matchedParts('de\ufb01ne', searchWords('def')).filter((part) => part.matched).map((part) => part.text);
    const beforeIntoFfi = matchedParts('o\ufb03ce', searchWords('off')).filter((part) => part.matched).map((part) => part.text);
    const trailingLigature = matchedParts('de\ufb01', searchWords('def')).filter((part) => part.matched).map((part) => part.text);
    expect([
      matchesAll([fold('The \ufb01re giant')], searchWords('fire')),
      matchesAll([fold('Hag\u2019s Hut')], searchWords("hag's")),
      partial,
      beforeIntoFi,
      beforeIntoFfi,
      trailingLigature,
    ]).toEqual([true, true, ['\ufb01'], ['de\ufb01'], ['o\ufb03'], ['de\ufb01']]);
  });

  it('takes a one-letter word before the last as a word of its own, and the last, still being typed, as a start', () => {
    expect([
      matchesAll([fold('this is my pain')], searchWords('i pain')),
      matchesAll([fold('I write this')], searchWords('i write')),
      matchesAll([fold('Crypt of the Wight')], searchWords('crypt w')),
      matchesAll([fold('Crypt of the Wight')], searchWords('crypt i')),
    ]).toEqual([false, true, true, false]);
  });

  it('marks words typed in a row where the text holds them in a row as one, and no stray letters inside words', () => {
    const note = 'I write this to remember. It is a pain: I really like this note taking.';
    const marked = matchedParts(note, searchWords('i really like this note taking')).filter((part) => part.matched).map((part) => part.text);
    expect(marked).toEqual(['I really like this note taking']);
  });

  it('marks each word at the start of a word where the words are not in a row', () => {
    const marked = matchedParts('The wight wakes at dusk, twice', searchWords('dusk wi')).filter((part) => part.matched).map((part) => part.text);
    expect(marked).toEqual(['wi', 'dusk']);
  });

  it('marks words in a row as one where some of the words typed are elsewhere', () => {
    const marked = matchedParts('Bog lights over the mire', searchWords('bog lights hut')).filter((part) => part.matched).map((part) => part.text);
    expect(marked).toEqual(['Bog lights']);
  });

  it('finds the best match: the words in a row first, else where most words typed stand closest', () => {
    const text = 'The wind. Later the ferryman waits by the ferry, the ferryman knows the way. Then the ferryman knows.';
    const run = bestMatch(text, searchWords('ferryman knows'));
    const near = bestMatch('a the long walk then. Far on, the way knows the man well', searchWords('the way man'));
    expect([run && text.slice(run.start, run.end), near && 'a the long walk then. Far on, the way knows the man well'.slice(near.start, near.end), bestMatch(text, searchWords('dragon'))]).toEqual([
      'ferryman knows', 'way knows the man', null,
    ]);
  });

  it('searches 500 noted highlights and marks the ones found within a frame', () => {
    const notes = Array.from({ length: 500 }, (_, at) => `Highlight ${at}. ${'The barrow is cold and the wind howls over the stones. '.repeat(8)}I really like this note taking ${at}.`);
    const folded = notes.map((note) => [fold(note)]);
    const times: number[] = [];
    for (const typed of ['i', 'i r', 'i really', 'i really like this', 'i really like this note taking', 'wind howls']) {
      const runs: number[] = [];
      for (let run = 0; run < 5; run++) {
        const start = performance.now();
        const words = searchWords(typed);
        notes.forEach((note, at) => {
          if (!matchesAll(folded[at] ?? [], words)) return;
          matchedParts(note, words);
          bestMatch(note, words);
        });
        runs.push(performance.now() - start);
      }
      times.push(runs.sort((a, b) => a - b)[2] ?? Infinity);
    }
    expect(Math.max(...times)).toBeLessThan(16);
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
