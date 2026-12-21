import { describe, expect, it } from 'vitest';
import type { BookSearchResult, PageTextGroup, SearchPlace } from '../../src/read/searchModel';
import { searchWords } from '../../src/read/sideSearch';
import { matchThumbPages } from '../../src/read/thumbSearch';

const placeOf = (page: number, top: number | null = null): SearchPlace => ({ page, top, rects: [], line: null, statblockId: null });

function textGroup(page: number, match: string, top: number, near = false): PageTextGroup {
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
      place: placeOf(page, top),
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
    expect(result.places.size).toBe(0);
  });

  it('filters by page label even for single-character queries', () => {
    const query = '1';
    const result = matchThumbPages(LABELS, searchWords(query), query, emptySearch(query, {
      page: { kind: 'page', page: 0 },
    }));
    expect(result.pages).toEqual([0, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18]);
  });

  it('returns every page matching full-text, heading, and contents hits in book order with exact before near', () => {
    const query = 'thief';
    const result = matchThumbPages(LABELS, searchWords(query), query, emptySearch(query, {
      contents: [{ kind: 'contents', title: 'Thief', page: 9, depth: 0, top: null, rank: 0, place: placeOf(9) }],
      headings: [{ kind: 'heading', title: 'Master Thief', page: 3, size: 14, rank: 1, place: placeOf(3, 120) }],
      textPages: [
        textGroup(12, 'thief', 240),
        textGroup(3, 'thief', 300),
        textGroup(1, 'chief', 90, true),
      ],
    }));
    expect(result.pages).toEqual([3, 9, 12, 1]);
    expect(result.places.get(3)?.top).toBe(120);
    expect(result.places.get(12)?.top).toBe(240);
    expect(result.places.get(1)?.top).toBe(90);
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
  });
});
