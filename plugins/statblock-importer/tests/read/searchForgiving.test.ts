import { describe, expect, it } from 'vitest';
import { foldText, originOf } from '../../src/read/bookSearch';
import type { RawIndexPage } from '../../src/read/headingDetect';
import { searchIndexedPages } from '../../src/read/searchEngine';
import { addWords, nearWords, oneOff, withAlike } from '../../src/read/searchNear';
import { parseSearchQuery, type ParsedQuery } from '../../src/read/searchQuery';
import { buildIndexedPage, type IndexedPage } from '../../src/read/searchSnippets';

/** A page of the lines given; one that starts with `# ` is set as a heading. */
function page(at: number, lines: readonly string[]): IndexedPage {
  const raw: RawIndexPage = {
    height: 792,
    lines: lines.map((line, index) => {
      const heading = line.startsWith('# ');
      return { text: heading ? line.slice(2) : line, size: heading ? 18 : 10, bold: heading, rect: [54, 60 + index * 14, 300, 70 + index * 14] as const, block: index };
    }),
  };
  return buildIndexedPage(at, raw, 10).indexed;
}

/** `text` as it is looked for in a book of `pages`: its words the book does not hold also as the book's words one letter off. */
function wanted(text: string, pages: readonly IndexedPage[]): ParsedQuery {
  const words = new Set<string>();
  for (const each of pages) addWords(each.folded.folded, words);
  return withAlike(parseSearchQuery(text), words);
}

/** What a search of `pages` finds: each line as its page, the words set apart in it, and whether it is only near. */
function found(text: string, pages: readonly IndexedPage[]): [number, string, boolean][] {
  return searchIndexedPages(pages, wanted(text, pages), []).textPages.flatMap((group) => group.hits.map((hit): [number, string, boolean] => [hit.page, hit.parts.filter((part) => part.match).map((part) => part.text).join('|'), hit.near === true]));
}

describe('a word broken at a line\'s end', () => {
  const pages = [page(0, ['The storm sent light-', 'ning over the ridge.', 'A well-', 'Known road, and a half-', 'moon over it.'])];

  it('is found as the one word it is, on the line it begins on, and its parts still on their own', () => {
    expect(found('lightning', pages)).toEqual([[0, 'light- ning', false]]);
    expect(found('halfmoon', pages)).toEqual([[0, 'half- moon', false]]);
    expect(found('light', pages)).toEqual([[0, 'light', false]]);
    expect(found('ning over', pages).map(([at]) => at)).toEqual([0]);
  });

  it('is not joined where the next line begins a new word with a capital', () => {
    expect(found('wellknown', pages)).toEqual([]);
    expect(found('well-', pages)).toEqual([[0, 'well-', false]]);
  });

  it('keeps every folded character at the place it came from, with the hyphen and the break left where they are printed', () => {
    const folded = foldText('light-\nning ﬁre', true);
    expect([folded.text, folded.folded]).toEqual(['light- ning ﬁre', 'lightning fire']);
    expect([...folded.folded].map((_, at) => originOf(folded, at))).toEqual([0, 1, 2, 3, 4, 7, 8, 9, 10, 11, 12, 12, 13, 14]);
    expect(originOf(folded, folded.folded.length)).toBe(folded.text.length);
  });
});

describe('a typed word and the letters it is found by', () => {
  const pages = [page(0, ['# Thornwake', 'The café of Thornwake sells ﬁne cloth.', 'Thornwakers pay no toll.']), page(1, ['The giant took a grant of land.', 'A storm over the story of the stone.'])];

  it('finds words that begin with it, and letters with and without accents and ligatures alike', () => {
    expect(found('thorn', pages).map(([, marked]) => marked)).toEqual(['Thorn', 'Thorn', 'Thorn']);
    expect(found('cafe', pages)).toEqual([[0, 'café', false]]);
    expect(found('fine', pages)).toEqual([[0, 'ﬁne', false]]);
  });

  it('finds a word one letter off where no word of the book begins as typed: one letter wrong, missing, too many, or two swapped', () => {
    for (const typed of ['thornwaek', 'thornwike', 'thornwke', 'thornwwake']) {
      expect(found(typed, pages), typed).toEqual([[0, 'Thornwake', true], [0, 'Thornwake', true]]);
    }
    const headings = searchIndexedPages(pages, wanted('thornwaek', pages), []).headings;
    expect(headings.map((heading) => [heading.title, heading.near])).toEqual([['Thornwake', true]]);
  });

  it('refuses what is further off: a short word, another first letter, two letters off, a part of a longer word', () => {
    expect(found('gint', pages)).toEqual([]);
    expect(found('fiant', pages)).toEqual([]);
    expect(found('thronwaek', pages)).toEqual([]);
    expect(found('mhornwake', pages)).toEqual([]);
  });

  it('looks for no near word where the book has the word as typed, or a word that begins with it', () => {
    // "grant" is one letter off "giant", and the book has "giant".
    expect(found('giant', pages)).toEqual([[1, 'giant', false]]);
    // "thornwake" is one letter off "thornwaker", and the book's "thornwakers" begins with that.
    expect(found('thornwaker', pages)).toEqual([[0, 'Thornwaker', false]]);
    expect(withAlike(parseSearchQuery('giant'), new Set(['giant', 'grant'])).alike).toBeUndefined();
    expect(withAlike(parseSearchQuery('giants'), new Set(['giant', 'grant'])).alike).toEqual([['giant']]);
  });

  it('never sets a word one letter off before the letters as typed, on a line that holds both', () => {
    // No word begins with "horns": "horny" is one letter off it, and "crookhorns" holds it as typed.
    const both = [page(0, ['The crookhorns blow horny tunes.', 'A horny toad sits there.'])];
    expect(found('horns', both)).toEqual([[0, 'horns', false], [0, 'horny', true]]);
  });

  it('tells one letter off from more and from the same word', () => {
    expect([oneOff('giant', 'grant'), oneOff('giant', 'giants'), oneOff('giant', 'gaint'), oneOff('giant', 'giant'), oneOff('giant', 'grunt'), oneOff('giant', 'giantess')]).toEqual([true, true, true, false, false, false]);
    expect(nearWords(new Set(['grant', 'giants', 'giant', 'slant', 'grunt']), 'giant')).toEqual(['giants', 'grant']);
  });
});

describe('several typed words', () => {
  const pages = [
    page(0, ['The amber light is far above.', 'Filler one two three four five six seven eight nine ten eleven twelve thirteen.', 'Filler fourteen fifteen sixteen seventeen eighteen nineteen twenty twenty-one.', 'Below hangs a lantern.']),
    page(1, ['An amber glow, and by the door a lantern.']),
    page(2, ['The amber lantern flickered once.']),
    page(3, ['An amber lanterm stood there.']),
  ];
  const order = (text: string): [number, string, boolean][] => searchIndexedPages(pages, wanted(text, pages), []).textPages.map((group) => [group.page, group.proximity, group.hits[0]?.near === true]);

  it('are found as the phrase typed first, then near each other, then on the same page, and last with a word one letter off', () => {
    expect(order('amber lantern')).toEqual([[2, 'phrase', false], [1, 'same-line', false], [0, 'scattered', false]]);
    // No word of the book begins with "lanterns": its "lantern" is one letter off it, its "lanterm" two.
    expect(order('amber lanterns')).toEqual([[1, 'same-line', true], [2, 'same-line', true], [0, 'scattered', true]]);
  });

  it('are taken as the exact phrase in quotes, which no near word stands in for', () => {
    expect(order('"amber lantern"')).toEqual([[2, 'same-line', false]]);
    expect(order('"amber lanterns"')).toEqual([]);
    // One word in quotes is that word and no other: unquoted, "lantern" stands in for it.
    expect([order('amber "lanterns"'), order('lanterns').length]).toEqual([[], 3]);
  });
});
