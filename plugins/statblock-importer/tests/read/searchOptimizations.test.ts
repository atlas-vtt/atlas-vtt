import { describe, expect, it } from 'vitest';
import { addBookWords, foldChar, foldText, originOf, statblockHits, type StatblockName } from '../../src/read/bookSearch';
import { charsPerLine, notePlain, noteStart, visualLines } from '../../src/read/notePreview';
import { addWords, withAlike } from '../../src/read/searchNear';
import { isWordCharAt, parseSearchQuery, resolveAlike } from '../../src/read/searchQuery';
import { bestMatch, fold, matchedParts, matchesAll, searchWords } from '../../src/read/sideSearch';
import { cleanParts, cleanTitle, isContentsLine } from '../../src/read/snippetClean';

describe('search fast paths match reference semantics', () => {
  it('addBookWords extracts the exact same vocabulary set as searchNear.addWords across ASCII, Unicode, surrogate pairs, and length bounds', () => {
    const samples = [
      'cat dog fire giant 1234 abcd-efgh',
      'a bc def ghij abcdefghijklmnopqrstuvwx abcdefghijklmnopqrstuvwxy',
      'café naïve résumé ﬁre — dragon’s αβγδ кириллица 𐐀𐐁𐐂𐐃',
      'mixed123letters4567words! punctuation, (parens) [brackets] "quotes"',
      '',
    ];
    for (const raw of samples) {
      const folded = foldText(raw, true).folded;
      const expected = new Set<string>();
      const actual = new Set<string>();
      addWords(folded, expected);
      addBookWords(folded, actual);
      expect([...actual].sort()).toEqual([...expected].sort());
    }
  });

  it('resolveAlike matches searchNear.withAlike identically, including prefix hits, transpositions, >6 cap, and growing vocabularies', () => {
    const words = new Set([
      'dragon', 'dragons', 'drake', 'draco', 'drain', 'drape', 'drank', 'drama', 'drawn', 'draft',
      'thornwake', 'thornwakers', 'giant', 'grant', 'slant', 'grunt', 'lantern', 'lanterm', 'wizard',
    ]);
    const queries = [
      'dragon', 'drago', 'dragan', 'dragn', 'draggon', 'dargon', 'drap', 'drape',
      'drakx', 'thornwaker', 'thornwaek', 'thornwike', 'thornwke', 'thornwwake',
      'giants', 'giant', '"giants"', 'amber lanterns', 'amber "lanterns"', 'strahd', 'xyz', 'a1234',
    ];
    for (const raw of queries) {
      const parsed = parseSearchQuery(raw);
      expect(resolveAlike(parsed, words), raw).toEqual(withAlike(parsed, words));
    }

    // Mutating the vocabulary set (as happens during background indexing) invalidates cached buckets.
    const growing = new Set(['lantern']);
    expect(resolveAlike(parseSearchQuery('lanterm'), growing).alike).toEqual([['lantern']]);
    growing.add('lanterm');
    expect(resolveAlike(parseSearchQuery('lanterm'), growing).alike).toBeUndefined();
  });

  it('isWordCharAt matches /[\\p{L}\\p{N}]/u for every ASCII code unit and Unicode characters', () => {
    const regex = /[\p{L}\p{N}]/u;
    let ascii = '';
    for (let code = 0; code < 128; code++) ascii += String.fromCharCode(code);
    for (let i = 0; i < ascii.length; i++) {
      expect(isWordCharAt(ascii, i), `code ${i}`).toBe(regex.test(ascii[i] ?? ''));
    }
    expect(isWordCharAt(ascii, -1)).toBe(false);
    expect(isWordCharAt(ascii, ascii.length)).toBe(false);
    const unicode = 'é—’α7•';
    for (let i = 0; i < unicode.length; i++) {
      expect(isWordCharAt(unicode, i), `unicode ${i}`).toBe(regex.test(unicode[i] ?? ''));
    }
  });

  it('foldText handles line-end hyphens, whitespace collapsing, non-ASCII letters, and foldChar caching identically', () => {
    const joined = foldText('café-\nnoir light-\nning soft\u00AD\nhyphen fig\u2010\nure non\u2011\nbreak well-\nKnown', true);
    expect(joined.folded).toBe('cafenoir lightning softhyphen figure nonbreak well- known');
    expect(originOf(joined, joined.folded.indexOf('noir'))).toBe(joined.text.indexOf('noir'));
    expect(foldText('  one \n  two\t\tthree\nfour  ').text).toBe('one two three four');
    expect([foldChar('É'), foldChar('É'), foldChar('’'), foldChar('ﬁ'), foldChar('ﬁ')]).toEqual(['e', 'e', "'", 'fi', 'fi']);
  });

  it('statblockHits caches folded names per array and reflects updated arrays', () => {
    const list: StatblockName[] = [
      { id: '1', page: 0, name: 'Élan Guard' },
      { id: '2', page: 1, name: 'Fire Giant' },
      { id: '3', page: 2, name: 'Giant Bat' },
    ];
    expect(statblockHits(list, 'elan').map((h) => h.id)).toEqual(['1']);
    expect(statblockHits(list, 'giant').map((h) => h.id)).toEqual(['3', '2']);
    const extended: StatblockName[] = [...list, { id: '4', page: 3, name: 'Giant Owl' }];
    expect(statblockHits(extended, 'giant').map((h) => h.id)).toEqual(['3', '4', '2']);
  });

  it('sideMatch preserves exact indices for 1:1 non-ASCII text, ligatures, single-word fast paths, and repeated textMatches calls', () => {
    const note = 'The dragon’s café — cold, and the dragon’s ﬁre burns.';
    expect(fold(note)).toBe("the dragon's cafe — cold, and the dragon's fire burns.");
    const words = searchWords('dragon fire');
    expect(matchesAll([fold(note)], words)).toBe(true);
    const parts = matchedParts(note, words);
    expect(parts.filter((p) => p.matched).map((p) => p.text)).toEqual(['dragon', 'dragon', 'ﬁre']);
    const best = bestMatch(note, words);
    expect(best && note.slice(best.start, best.end)).toBe('dragon’s ﬁre');

    // Single-word fast path on 1:1 non-ASCII text (no ligatures) and repeated query switching.
    const curly = 'The dragon’s café waits by the café gate.';
    const cafeWords = searchWords('cafe');
    expect(matchedParts(curly, cafeWords).filter((p) => p.matched).map((p) => p.text)).toEqual(['café', 'café']);
    expect(bestMatch(curly, cafeWords)).toEqual({ start: 13, end: 17 });
    expect(bestMatch(curly, searchWords('gate'))).toEqual({ start: 36, end: 40 });
  });

  it('notePreview and snippetClean fast paths preserve plain text, markdown stripping, line counts, and leader detection', () => {
    expect(notePlain('  Plain note without marks  ')).toBe('Plain note without marks');
    expect(notePlain('Line one\n\n\n  \nLine two')).toBe('Line one\nLine two');
    expect(notePlain('**Bold** [[Page|alias]] `code`')).toBe('Bold alias code');
    const wrapped = 'First line here\nSecond longer line with words\nThird';
    expect(visualLines(wrapped, 10)).toBe(6);
    expect(charsPerLine(wrapped, 4)).toBe(15);
    expect(noteStart('Short line.\nSecond line.\nThird line has dragon here.', searchWords('dragon'))).toBe(0);

    expect(isContentsLine([{ text: 'No dots here', match: false }])).toBe(false);
    expect(isContentsLine([{ text: 'Chapter 1 . . . . . 12', match: false }])).toBe(true);
    expect(cleanTitle('ANCIENT RED DRAGON')).toBe('Ancient Red Dragon');
    expect(cleanParts([{ text: 'TWIL I GHT ', match: false }, { text: 'grove', match: true }], new Set(['twilight']))).toEqual([
      { text: 'Twilight ', match: false },
      { text: 'grove', match: true },
    ]);
  });
});
