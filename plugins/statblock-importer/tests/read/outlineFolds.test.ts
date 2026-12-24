import { describe, expect, it } from 'vitest';
import { chainOf, foldedOutline, openEntriesOf, parentKeys, searchedRows, shownFor, withOpenEntry } from '../../src/read/outlineFolds';
import { newReaderRecord, parseReaderRecord, readerFile, readerReducer } from '../../src/read/readerRecord';
import { searchOutline, searchWords, type Searchable } from '../../src/read/sideSearch';
import { bookPdf } from '../scanJob/scanFixtures';

/** Wilds (Marsh, Fen (Bog)), Caves (Deeps), Peaks: each entry keyed by its name, its name its only text. */
const OUTLINE: readonly Searchable<{ key: string }>[] = ([['Wilds', 0], ['Marsh', 1], ['Fen', 1], ['Bog', 2], ['Caves', 0], ['Deeps', 1], ['Peaks', 0]] as const)
  .map(([key, depth]) => ({ item: { key }, depth, folded: [key.toLowerCase()] }));
const PARENTS = parentKeys(OUTLINE);
const keysOf = (rows: readonly { item: { key: string } }[]): string[] => rows.map((row) => row.item.key);
const openOnly = (...keys: string[]) => (key: string): boolean => keys.includes(key);

describe('the contents\' folds', () => {
  it('knows the entries with entries under them, and the entries above one', () => {
    expect([...PARENTS]).toEqual(['Wilds', 'Fen', 'Caves']);
    expect([chainOf(OUTLINE, 'Bog'), chainOf(OUTLINE, 'Deeps'), chainOf(OUTLINE, 'Peaks'), chainOf(OUTLINE, null), chainOf(OUTLINE, 'Nowhere')]).toEqual([['Wilds', 'Fen'], ['Caves'], [], [], []]);
  });

  it('shows only the entries whose entries above are all open, each parent with its state', () => {
    expect(keysOf(foldedOutline(OUTLINE, PARENTS, openOnly()))).toEqual(['Wilds', 'Caves', 'Peaks']);
    // An open entry under a closed one stays hidden with it.
    expect(keysOf(foldedOutline(OUTLINE, PARENTS, openOnly('Fen')))).toEqual(['Wilds', 'Caves', 'Peaks']);
    const rows = foldedOutline(OUTLINE, PARENTS, openOnly('Wilds', 'Caves'));
    expect(rows.map(({ item, parent, open }) => [item.key, parent, open])).toEqual([
      ['Wilds', true, true], ['Marsh', false, false], ['Fen', true, false], ['Caves', true, true], ['Deeps', false, false], ['Peaks', false, false],
    ]);
  });

  it('shows what a search finds wherever it stands, and the row that stands for an entry folded away', () => {
    const found = searchedRows(searchOutline(OUTLINE, searchWords('bog')), PARENTS);
    expect(found.map(({ item, match, open }) => [item.key, match, open])).toEqual([['Wilds', false, true], ['Fen', false, true], ['Bog', true, true]]);
    const folded = foldedOutline(OUTLINE, PARENTS, openOnly('Wilds'));
    expect([shownFor(folded, 'Bog', ['Wilds', 'Fen']), shownFor(folded, 'Marsh', ['Wilds']), shownFor(folded, null, []), shownFor(found, 'Deeps', [])]).toEqual([2, 1, -1, -1]);
  });

  it('keeps the entries opened by hand once each, the latest when there are too many, and reads them from a file as untrusted', () => {
    const one = withOpenEntry([], 'a', true);
    expect([one, withOpenEntry(one, 'a', true) === one, withOpenEntry(one, 'b', false) === one, withOpenEntry(one, 'a', false), withOpenEntry(one, '', true)]).toEqual([['a'], true, true, [], ['a']]);
    const many = Array.from({ length: 2000 }, (_, at) => `k${at}`);
    expect(withOpenEntry(many, 'last', true).slice(-2)).toEqual(['k1999', 'last']);
    expect(withOpenEntry(many, 'last', true)).toHaveLength(2000);
    expect([openEntriesOf(['a', 'a', '', 3, null, 'b', 'x'.repeat(1001)]), openEntriesOf('a'), openEntriesOf([]), openEntriesOf([1])]).toEqual([['a', 'b'], null, null, null]);
  });
});

describe('the reader record\'s open entries', () => {
  const SHA = 'f00d'.repeat(16);
  const pdf = bookPdf(SHA, 'Book.pdf', 20);

  it('opens and closes an entry, leaves no field where none is open, and keeps them through the record\'s file', () => {
    const base = newReaderRecord(pdf);
    const opened = readerReducer(base, { type: 'contentsOpen', key: '0:Wilds', open: true });
    expect([opened.contentsOpen, readerReducer(opened, { type: 'contentsOpen', key: '0:Wilds', open: true })]).toEqual([['0:Wilds'], opened]);
    const both = readerReducer(opened, { type: 'contentsOpen', key: 'index-2/0:A', open: true });
    expect(parseReaderRecord(JSON.stringify(readerFile(both)), SHA)?.contentsOpen).toEqual(['0:Wilds', 'index-2/0:A']);
    const closed = readerReducer(readerReducer(both, { type: 'contentsOpen', key: '0:Wilds', open: false }), { type: 'contentsOpen', key: 'index-2/0:A', open: false });
    expect(['contentsOpen' in closed, readerReducer(closed, { type: 'contentsOpen', key: 'gone', open: false })]).toEqual([false, closed]);
    expect(parseReaderRecord(JSON.stringify({ ...readerFile(base), contentsOpen: ['0:Wilds', 7] }), SHA)?.contentsOpen).toEqual(['0:Wilds']);
    expect(parseReaderRecord(JSON.stringify({ ...readerFile(base), contentsOpen: 'all' }), SHA)).not.toHaveProperty('contentsOpen');
  });
});
