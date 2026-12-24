import { describe, expect, it } from 'vitest';
import type { Rect } from '../../src/geometry/rect';
import type { BookSearchResult, PageTextGroup, SearchPlace } from '../../src/read/searchModel';
import { searchWords } from '../../src/read/sideSearch';
import { matchThumbPages } from '../../src/read/thumbSearch';

const placeOf = (page: number, top: number | null = null, rects: readonly Rect[] = []): SearchPlace => ({ page, top, rects, line: rects.length ? 0 : null, statblockId: null });

function textGroup(page: number, match: string, top: number, rects: readonly Rect[] = [[40, top, 240, top + 12]], near = false): PageTextGroup {
  return {
    page,
    count: 1,
    proximity: 'same-line',
    hits: [{
      kind: 'text',
      page,
      index: 0,
      line: 0,
      wholeWord: true,
      proximity: 'same-line',
      ...(near ? { near: true } : {}),
      snippet: { before: '', match, after: '' },
      parts: [{ text: match, match: true }],
      place: placeOf(page, top, rects),
    }],
  };
}

function emptySearch(query: string, overrides: Partial<BookSearchResult> = {}): BookSearchResult {
  return {
    query,
    page: null,
    statblocks: [],
    contents: [],
    headings: [],
    textPages: [],
    textCount: 0,
    alike: [],
    index: { phase: 'ready', indexed: 20, total: 20, share: 1 },
    status: 'done',
    flat: [],
    ...overrides,
  };
}

const LABELS = Array.from({ length: 20 }, (_, i) => String(i + 1));

describe('matchThumbPages', () => {
  it('returns every page when the query is empty', () => {
    const result = matchThumbPages(LABELS, [], '', emptySearch(''));
    expect(result.pages).toEqual(Array.from({ length: 20 }, (_, i) => i));
    expect(result.matches.size).toBe(0);
  });

  it('filters by page label even for single-character queries', () => {
    const query = '1';
    const result = matchThumbPages(LABELS, searchWords(query), query, emptySearch(query, {
      page: { kind: 'page', page: 0 },
    }));
    expect(result.pages).toEqual([0, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18]);
  });

  it('returns matching pages in book order with exact before near, collecting hit rects and preferring hits with boxes', () => {
    const query = 'thief';
    const headingRect: Rect = [50, 120, 260, 136];
    const lineRect: Rect = [50, 300, 280, 312];
    const page12Rect: Rect = [40, 240, 240, 252];
    const nearRect: Rect = [40, 90, 210, 102];
    const result = matchThumbPages(LABELS, searchWords(query), query, emptySearch(query, {
      contents: [{ kind: 'contents', title: 'Thief', page: 9, depth: 0, top: 60, rank: 0, place: placeOf(9, 60) }],
      headings: [{ kind: 'heading', title: 'Master Thief', page: 3, size: 14, rank: 1, place: placeOf(3, 120, [headingRect]) }],
      textPages: [
        textGroup(12, 'thief', 240, [page12Rect]),
        textGroup(3, 'thief', 300, [lineRect]),
        textGroup(9, 'thief', 180, [[40, 180, 220, 192]]),
        textGroup(1, 'chief', 90, [nearRect], true),
      ],
    }));
    expect(result.pages).toEqual([3, 9, 12, 1]);
    expect(result.matches.get(3)?.place.top).toBe(120);
    expect(result.matches.get(3)?.rects).toEqual([headingRect, lineRect]);
    expect(result.matches.get(3)?.markHit?.rects).toEqual([headingRect]);
    // Page 9 had both a contents hit (no rects) and a text hit (with rects); text hit wins for markHit so FindMarks sets it apart.
    expect(result.matches.get(9)?.markHit?.rects).toEqual([[40, 180, 220, 192]]);
    expect(result.matches.get(9)?.rects).toEqual([[40, 180, 220, 192]]);
    expect(result.matches.get(12)?.rects).toEqual([page12Rect]);
    expect(result.matches.get(1)?.rects).toEqual([nearRect]);
  });

  it('puts an exact page number match ahead of text matches mentioning that number, without duplicates', () => {
    const query = '12';
    const result = matchThumbPages(LABELS, searchWords(query), query, emptySearch(query, {
      page: { kind: 'page', page: 11 },
      textPages: [
        textGroup(2, '12', 100),
        textGroup(11, '12', 200),
      ],
    }));
    expect(result.pages).toEqual([11, 2]);
    expect(result.matches.get(11)?.rects).toEqual([[40, 200, 240, 212]]);
  });
});
