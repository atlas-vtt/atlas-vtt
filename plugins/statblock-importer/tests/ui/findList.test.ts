import { describe, expect, it } from 'vitest';
import type { ContentsHit, HeadingHit, PageTextGroup, SearchPlace, SnippetPart, TextLineHit, TitleMatchRank } from '../../src/read/searchModel';
import { cutLine, findList, hitOfRow, rowIndexOfKey, rowOfHit } from '../../src/ui/read/find/findList';
import { findKey, NO_CURSOR, placeOfCursor } from '../../src/ui/read/find/findWalk';

const place = (page: number): SearchPlace => ({ page, top: null, rects: [], line: null, statblockId: null });
const contents = (title: string, page: number, rank: TitleMatchRank): ContentsHit => ({ kind: 'contents', title, page, depth: 0, top: null, rank, place: place(page) });
const heading = (title: string, page: number, rank: TitleMatchRank): HeadingHit => ({ kind: 'heading', title, page, size: 18, rank, place: place(page) });
function line(page: number, at: number, parts: readonly SnippetPart[]): TextLineHit {
  return { kind: 'text', page, index: at, line: at, wholeWord: true, proximity: 'same-line', snippet: { before: '', match: '', after: '' }, parts, place: place(page) };
}
const group = (page: number, count: number): PageTextGroup => ({ page, count, proximity: 'same-line', hits: Array.from({ length: count }, (_, at) => line(page, at, [{ text: 'salt', match: true }])) });

describe('the search\'s list', () => {
  it('leads with the page a number names, then the titles with the closest match first, then the text under its pages', () => {
    const list = findList({
      page: { kind: 'page', page: 11 },
      statblocks: [],
      contents: [contents('Basalt Coast', 40, 2), contents('The Salt Marches', 2, 1)],
      headings: [heading('Salt', 90, 0)],
      textPages: [group(3, 2), group(7, 1)],
    });
    expect(list.rows.map((row, index) => (row.kind === 'hit' ? `${row.hit.kind} ${hitOfRow(list, index)}` : row.kind === 'section' ? `${row.section} ${row.count}` : `page ${row.page + 1} (${row.count})`))).toEqual([
      'page 0', 'titles 3', 'heading 1', 'contents 2', 'contents 3', 'text 3', 'page 4 (2)', 'text 4', 'text 5', 'page 8 (1)', 'text 6',
    ]);
    expect(list.hits.slice(1, 4).map((hit) => ('title' in hit ? hit.title : ''))).toEqual(['Salt', 'The Salt Marches', 'Basalt Coast']);
    expect(list.hits.map((_, at) => rowOfHit(list, at))).toEqual([0, 2, 3, 4, 7, 8, 10]);
    expect(rowOfHit(list, 7)).toBeUndefined();
  });

  it('keeps the cursor on its result while pages arrive before it, and falls back to the first once it is gone', () => {
    const before = findList({ page: null, statblocks: [], contents: [], headings: [], textPages: [group(7, 2)] });
    const cursor = { ...NO_CURSOR, key: findKey(before, 1) };
    const after = findList({ page: null, statblocks: [], contents: [], headings: [], textPages: [group(3, 2), group(7, 2)] });
    expect([placeOfCursor(before, cursor), placeOfCursor(after, cursor)]).toEqual([1, 3]);
    expect(placeOfCursor(findList({ page: null, statblocks: [], contents: [], headings: [], textPages: [group(3, 2)] }), cursor)).toBe(0);
  });

  it('looks up row indexes by key in O(1) for every row and returns -1 for missing keys', () => {
    const list = findList({ page: { kind: 'page', page: 2 }, statblocks: [], contents: [], headings: [heading('Salt', 0, 0)], textPages: [group(0, 3), group(4, 2)] });
    list.rows.forEach((row, index) => {
      expect(rowIndexOfKey(list.rows, row.key)).toBe(index);
    });
    expect(rowIndexOfKey(list.rows, 'missing:row')).toBe(-1);
  });
});

describe('a line of the text in the list', () => {
  const hit = line(0, 0, [{ text: '…the ferry crosses twice a day, and the old ', match: false }, { text: 'salt', match: true }, { text: ' road', match: false }]);

  it('cuts what leads up to the match at a word, so the match stands in view in a narrow list', () => {
    expect(cutLine(hit.parts, 14)).toEqual({ lead: '…and the old ', rest: hit.parts.slice(1) });
    expect(cutLine(hit.parts, 200).lead).toBe('…the ferry crosses twice a day, and the old ');
  });

  it('leaves a line that starts with its match as it is', () => {
    const first = line(0, 0, [{ text: 'Salt', match: true }, { text: ' is taxed', match: false }]);
    expect(cutLine(first.parts, 4)).toEqual({ lead: '', rest: first.parts });
  });
});
