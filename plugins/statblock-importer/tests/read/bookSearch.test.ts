import { describe, expect, it } from 'vitest';
import { draftOf } from '../../src/scanJob/book/bookDraft';
import { foldText, pageHit, statblockHits, textHits, type StatblockName } from '../../src/read/bookSearch';
import { fileNumbers } from '../../src/read/pageNumbers';
import { statblockNames } from '../../src/scanJob/scanJobTypes';
import { bookPdf, statblock } from '../scanJob/scanFixtures';

const CHOICE = { templateId: null, createMode: 'new', folder: 'Book' } as const;

function statblocks(...names: string[]): StatblockName[] {
  return statblockNames(draftOf(bookPdf('f00d', 'Book.pdf', 20), names.map((name, index) => statblock(index + 1, { name })), CHOICE).statblocks);
}

function names(hits: ReturnType<typeof statblockHits>): string[] {
  return hits.map((hit) => hit.name);
}

describe('statblocks found by name', () => {
  it('match any part of a name, whatever its case and accents', () => {
    const book = statblocks('Wombat', 'Élan Wisp', 'Giant Owl', 'Mossling Æther');
    expect(names(statblockHits(book, 'BAT'))).toEqual(['Wombat']);
    expect(names(statblockHits(book, 'elan'))).toEqual(['Élan Wisp']);
    expect(names(statblockHits(book, 'ÉLAN w'))).toEqual(['Élan Wisp']);
    expect(names(statblockHits(book, 'ant o'))).toEqual(['Giant Owl']);
    expect(names(statblockHits(book, 'owlbear'))).toEqual([]);
    expect(statblockHits(book, '   ')).toEqual([]);
  });

  it('list names that start with the query first, then those with a word that does, then the rest, each in the book\'s order', () => {
    const book = statblocks('Wombat', 'Cave Bat', 'Bat Swarm', 'Acrobat', 'Giant Bat', 'Battle Hound');
    expect(names(statblockHits(book, 'bat'))).toEqual(['Bat Swarm', 'Battle Hound', 'Cave Bat', 'Giant Bat', 'Wombat', 'Acrobat']);
  });

  it('give each statblock\'s page and id, and pass over statblocks without a name', () => {
    const book = statblockNames(draftOf(bookPdf('f00d', 'Book.pdf', 20), [statblock(4, { name: 'Cave Bat' }), statblock(6, { hp: 3 }), statblock(9, { name: '  ' })], CHOICE).statblocks);
    expect(statblockHits(book, 'a')).toEqual([{ kind: 'statblock', id: 'statblock-4', name: 'Cave Bat', page: 4 }]);
  });
});

describe('a page found by its number', () => {
  it('reads a number with or without "p." or "page", counted from 1, as a page of the book', () => {
    expect(pageHit('12', fileNumbers(20))).toEqual({ kind: 'page', page: 11 });
    expect(pageHit(' p. 3 ', fileNumbers(20))).toEqual({ kind: 'page', page: 2 });
    expect(pageHit('P7', fileNumbers(20))).toEqual({ kind: 'page', page: 6 });
    expect(pageHit('page 20', fileNumbers(20))).toEqual({ kind: 'page', page: 19 });
    expect(pageHit('1', fileNumbers(1))).toEqual({ kind: 'page', page: 0 });
  });

  it('offers no page beyond the book, nor for anything that is not a page number', () => {
    expect(pageHit('21', fileNumbers(20))).toBeNull();
    expect(pageHit('0', fileNumbers(20))).toBeNull();
    expect(pageHit('-3', fileNumbers(20))).toBeNull();
    expect(pageHit('12a', fileNumbers(20))).toBeNull();
    expect(pageHit('bat 12', fileNumbers(20))).toBeNull();
    expect(pageHit('', fileNumbers(20))).toBeNull();
  });
});

describe('matches in a page\'s text', () => {
  const PAGE = 'The cave is dark. A swarm of bats hangs from the ceiling and wakes at the first light of a torch carried in by careless delvers, who then flee.';

  it('show the words around the match, cut at whole words, the match as written on the page', () => {
    const [hit] = textHits(foldText(PAGE), 'swarm of bats', 7, 3);
    expect(hit).toEqual({ kind: 'text', page: 7, index: 0, snippet: { before: 'The cave is dark. A ', match: 'swarm of bats', after: ' hangs from the ceiling and wakes at…' } });
    const [late] = textHits(foldText(PAGE), 'flee', 7, 3);
    expect(late?.snippet).toEqual({ before: '…in by careless delvers, who then ', match: 'flee', after: '.' });
  });

  it('find a query whatever its case, accents, ligatures and white space, and keep the page\'s own spelling', () => {
    const text = foldText('Le  Café\nﬁnal  ÉTAGE');
    expect(textHits(text, 'cafe fi', 0, 3).map((hit) => hit.snippet.match)).toEqual(['Café ﬁ']);
    expect(textHits(text, 'etage', 0, 3).map((hit) => hit.snippet)).toEqual([{ before: 'Le Café ﬁnal ', match: 'ÉTAGE', after: '' }]);
  });

  it('print a font\'s private glyph, a control character or a code point never assigned as one space, and still match across it', () => {
    const text = foldText('ACID BURROWER Tier \uE541 Solo, an\u0007 insect \uFFFD');
    const [hit] = textHits(text, 'acid burrower', 0, 3);
    expect(hit?.snippet).toEqual({ before: '', match: 'ACID BURROWER', after: ' Tier Solo, an insect ' });
    expect(textHits(text, 'tier \uE541 solo', 0, 3).map((each) => each.snippet.match)).toEqual(['Tier Solo']);
    expect(textHits(foldText('Before \u{50000} after'), 'after', 0, 3)[0]?.snippet.before).toBe('Before ');
  });

  it('list every match up to the limit', () => {
    const text = foldText('bat, bat and a bat');
    expect(textHits(text, 'bat', 2, 5)).toHaveLength(3);
    expect(textHits(text, 'bat', 2, 2)).toHaveLength(2);
    expect(textHits(text, 'owl', 2, 5)).toEqual([]);
  });
});
