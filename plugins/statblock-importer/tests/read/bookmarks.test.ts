import { describe, expect, it } from 'vitest';
import { draftOf, type BookDraft } from '../../src/scanJob/book/bookDraft';
import { bookmarkEntries, bookmarkInView, bookmarkNamesOf, bookmarksOf, namedBookmark, toggledBookmark } from '../../src/read/bookmarks';
import { statblockNames } from '../../src/scanJob/scanJobTypes';
import { bookPdf, statblock } from '../scanJob/scanFixtures';

const PDF = bookPdf('f00d', 'Book.pdf', 10);

function book(): BookDraft {
  return draftOf(PDF, [statblock(2, { hp: 4 }), statblock(2, { name: 'Cave Bat' }), statblock(5, { name: 'Giant Owl' })], { templateId: null, createMode: 'new', folder: 'Book' });
}

function marked(...pages: number[]): readonly number[] {
  return pages.reduce<readonly number[]>((current, page) => toggledBookmark(current, page), []);
}

describe('a book\'s bookmarks', () => {
  it('are kept in page order, each page once, and a page marked again is no longer marked', () => {
    expect(marked(7, 2, 9, 0)).toEqual([0, 2, 7, 9]);
    expect(marked(7, 2, 7)).toEqual([2]);
    expect(marked(3, 3)).toEqual([]);
  });

  it('are read back from a file as the book\'s whole pages, in order, each once', () => {
    expect(bookmarksOf([8, 3, 3, 12, -1, 1.5, '4', null], 10)).toEqual([3, 8]);
    expect(bookmarksOf('p. 5', 10)).toEqual([]);
    expect(bookmarksOf(undefined, 10)).toEqual([]);
  });

  it('are listed with the name the user gave, else the first named statblock on the page, and without one before the book was read for statblocks', () => {
    const names = statblockNames(book().statblocks);
    expect(bookmarkEntries(marked(5, 2, 8), {}, names)).toEqual([{ page: 2, name: 'Cave Bat', given: '' }, { page: 5, name: 'Giant Owl', given: '' }, { page: 8, name: null, given: '' }]);
    expect(bookmarkEntries(marked(5, 8), { 5: 'The owl\'s nest', 8: 'Map' }, names)).toEqual([{ page: 5, name: 'The owl\'s nest', given: 'The owl\'s nest' }, { page: 8, name: 'Map', given: 'Map' }]);
    expect(bookmarkEntries([4], {}, [])).toEqual([{ page: 4, name: null, given: '' }]);
  });

  it('are one for the pages in view: the marked page among them, else their first', () => {
    expect(bookmarkInView([2, 9], [3, 4])).toEqual({ page: 3, marked: false });
    expect(bookmarkInView([4, 9], [3, 4])).toEqual({ page: 4, marked: true });
    expect(bookmarkInView([3, 4], [3, 4])).toEqual({ page: 3, marked: true });
    expect(bookmarkInView([], [7])).toEqual({ page: 7, marked: false });
  });

  it('keep a name as one trimmed line of bounded length, and an empty name is none', () => {
    expect(namedBookmark({}, 3, '  The   long\n hall ')).toEqual({ 3: 'The long hall' });
    expect(namedBookmark({ 3: 'Hall', 5: 'Gate' }, 3, '   ')).toEqual({ 5: 'Gate' });
    expect(namedBookmark({}, 3, 'x'.repeat(400))[3]).toHaveLength(120);
  });

  it('read their names back from a file for the pages still marked, and nothing that is no name', () => {
    expect(bookmarkNamesOf({ 2: ' Hall ', 5: 7, 6: 'Not marked', 8: '' }, [2, 5, 8])).toEqual({ 2: 'Hall' });
    expect(bookmarkNamesOf(['Hall'], [])).toEqual({});
    expect(bookmarkNamesOf('Hall', [0])).toEqual({});
    expect(bookmarkNamesOf(undefined, [2])).toEqual({});
  });
});
