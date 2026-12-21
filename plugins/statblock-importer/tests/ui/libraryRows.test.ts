import { describe, expect, it } from 'vitest';
import type { HeadingHit, TextLineHit } from '../../src/read/searchModel';
import type { ShelfBookResult } from '../../src/shelf/shelfSearch';
import { hitGroups, libraryRows, type HitGroup, type ShelfHit } from '../../src/ui/shelf/libraryRows';

function heading(title: string, page: number, line: number, near = false): HeadingHit {
  return { kind: 'heading', title, page, size: 18, rank: 0, near, place: { page, top: null, rects: [], line, statblockId: null } };
}

function text(said: string, page: number, line: number, near = false): TextLineHit {
  const [before = '', after = ''] = said.split('druid');
  return {
    kind: 'text', page, index: 0, line, wholeWord: true, proximity: 'same-line', near,
    snippet: { before, match: 'druid', after },
    parts: [{ text: before, match: false }, { text: 'druid', match: true }, { text: after, match: false }],
    place: { page, top: null, rects: [], line, statblockId: null },
  };
}

/** A group as it reads: its kind, page and how many it stands for. */
const said = (group: HitGroup): string => (group.kind === 'section' ? `section ${group.hit.title} p${group.hit.page} ×${group.pages}` : `${group.contents ? 'contents' : 'page'} p${group.hit.page} ×${group.count}`);

describe('a book\'s results as the library\'s list groups them', () => {
  it('lists a page once, with its first line and how many of its lines hold the search', () => {
    const hits = [text('a druid sleeps', 117, 3), text('the druid wakes', 117, 9), text('druid again', 117, 12), text('one druid', 120, 1)];
    expect(hitGroups(hits).map(said)).toEqual(['page p117 ×3', 'page p120 ×1']);
    expect(hitGroups(hits)[0]?.hit).toBe(hits[0]);
    // Where only a page's first line is at hand, its count says how many it has.
    expect(hitGroups([hits[0] as ShelfHit], new Map([[117, 7]])).map(said)).toEqual(['page p117 ×7']);
  });

  it('lists a title once however many pages it heads, and leaves out the line the title itself stands on', () => {
    const hits = [heading('DRUID', 13, 0), heading('Druid', 29, 4), text('DRUID', 13, 0), text('a druid speaks', 13, 6), text('DRUID', 29, 4)];
    expect(hitGroups(hits).map(said)).toEqual(['section DRUID p13 ×2', 'page p13 ×1']);
  });

  it('keeps titles and lines one letter off apart from those found as typed', () => {
    const hits = [heading('Druid', 13, 0), heading('Drood', 40, 0, true), text('a druid', 13, 5), text('a drood', 40, 5, true)];
    expect(hitGroups(hits).map((group) => `${said(group)}${group.hit.near ? ' near' : ''}`)).toEqual(['section Druid p13 ×1', 'section Drood p40 ×1 near', 'page p13 ×1', 'page p40 ×1 near']);
  });

  it('drops a table of contents\' lines where the book has a title that holds the search, and gathers them in one row where it has none', () => {
    const contents = [text('28 druid . . . . . . . . 30', 2, 10), text('Circle of the druid . . . . . . 34', 2, 11), text('Druid ......... 30', 5, 3)];
    const running = text('the druid waits', 30, 2);
    expect(hitGroups([heading('Druid', 30, 0), ...contents, running]).map(said)).toEqual(['section Druid p30 ×1', 'page p30 ×1']);
    expect(hitGroups([...contents, running]).map(said)).toEqual(['page p30 ×1', 'contents p2 ×3']);
  });

  it('shows the rest of a book\'s results only where its rows leave some out', () => {
    const book = (count: number, shown: number): ShelfBookResult => ({
      sha256: `b${count}`, title: 'Codex', count, tier: 1, top: [], byPage: [text('a druid', 1, 0)], pageLines: new Map([[1, shown]]), shown, alike: [], notes: [],
    });
    const kinds = (books: ShelfBookResult[]): string[] => libraryRows(books, new Map(), new Set()).map((row) => (row.kind === 'more' ? `more ${row.more}` : row.kind));
    expect(kinds([book(3, 3)])).toEqual(['book', 'page']);
    expect(kinds([book(9, 3)])).toEqual(['book', 'page', 'more 6']);
  });
});
