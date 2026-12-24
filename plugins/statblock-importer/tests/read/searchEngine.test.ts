import { describe, expect, it } from 'vitest';
import { foldText } from '../../src/read/bookSearch';
import type { RawIndexPage } from '../../src/read/headingDetect';
import { searchHeadings, searchIndexedPages, searchPageText } from '../../src/read/searchEngine';
import { flattenContents, parseSearchQuery, searchContents } from '../../src/read/searchQuery';
import { buildIndexedPage, type IndexedPage } from '../../src/read/searchSnippets';
import { runSlicedSearch } from '../../src/read/slicedSearch';
import type { OutlineEntry } from '../../src/source/pdfTypes';

function makePage(page: number, lines: readonly { readonly text: string; readonly size?: number; readonly bold?: boolean; readonly y?: number }[], bookBody = 10): IndexedPage {
  const raw: RawIndexPage = {
    height: 792,
    lines: lines.map((entry, index) => ({
      text: entry.text,
      size: entry.size ?? 10,
      bold: entry.bold ?? false,
      rect: [54, entry.y ?? 60 + index * 14, 300, (entry.y ?? 60 + index * 14) + (entry.size ?? 10)] as const,
      block: index,
    })),
  };
  return buildIndexedPage(page, raw, bookBody).indexed;
}

describe('folding and query parsing', () => {
  it('folds curly apostrophes, non-breaking hyphens, accents and ligatures while keeping origin null when lengths match', () => {
    const plain = foldText('Wizard’s Sage\u2011Touched Café');
    expect(plain.folded).toBe("wizard's sage-touched cafe");
    expect(plain.origin).toBeNull();

    const ligature = foldText('A ﬁne ﬂame');
    expect(ligature.folded).toBe('a fine flame');
    expect(ligature.origin).not.toBeNull();
  });

  it('parses single words, several words, and quoted exact phrases including unclosed trailing quotes', () => {
    expect(parseSearchQuery('amber lantern').terms).toEqual([
      { text: 'amber', phrase: false },
      { text: 'lantern', phrase: false },
    ]);
    expect(parseSearchQuery('"amber lantern" ridge').terms).toEqual([
      { text: 'amber lantern', phrase: true },
      { text: 'ridge', phrase: false },
    ]);
    expect(parseSearchQuery('"amber lantern').terms).toEqual([{ text: 'amber lantern', phrase: true }]);
  });
});

describe('contents and heading ranking', () => {
  const outline: readonly OutlineEntry[] = [
    {
      title: 'Cinderhollow',
      page: 2,
      top: 40,
      children: [
        { title: 'Hollow Marsh', page: 5, top: 100, children: [] },
        { title: 'The Hollow', page: 8, top: 60, children: [] },
        { title: 'Hollow', page: 12, top: 50, children: [] },
      ],
    },
    { title: 'Hollowed Ridge', page: 18, top: null, children: [] },
  ];

  it('ranks contents starts-with (exact first) before word-start before substring, preserving depth and top', () => {
    const flat = flattenContents(outline);
    const hits = searchContents(flat, parseSearchQuery('hollow'));
    expect(hits.map((hit) => [hit.title, hit.page, hit.depth, hit.top, hit.rank])).toEqual([
      ['Hollow', 12, 1, 50, 0],
      ['Hollow Marsh', 5, 1, 100, 0],
      ['Hollowed Ridge', 18, 0, null, 0],
      ['The Hollow', 8, 1, 60, 1],
      ['Cinderhollow', 2, 0, 40, 2],
    ]);
  });

  it('ranks detected headings the same way and omits headings already present in contents for that page and title', () => {
    const pages: IndexedPage[] = [
      makePage(5, [{ text: 'Hollow Marsh', size: 16, bold: true }, { text: 'Body text on page five.', size: 10 }]),
      makePage(6, [{ text: 'Hollow Marsh', size: 16, bold: true }, { text: 'Deep Hollow', size: 14, bold: true }, { text: 'Body text on page six.', size: 10 }]),
      makePage(9, [{ text: 'Stonehollow', size: 14, bold: true }, { text: 'Body text on page nine.', size: 10 }]),
    ];
    const query = parseSearchQuery('hollow');
    const contents = searchContents(flattenContents(outline), query);
    const headings = searchHeadings(pages, query, contents);
    // Page 5 "Hollow Marsh" is omitted because contents already gave (page 5, "Hollow Marsh"); page 6 keeps it.
    expect(headings.map((hit) => [hit.title, hit.page, hit.rank])).toEqual([
      ['Hollow Marsh', 6, 0],
      ['Deep Hollow', 6, 1],
      ['Stonehollow', 9, 2],
    ]);
    expect(headings[0]?.place.rects.length).toBe(1);
    expect(headings[0]?.place.top).toBe(60);
  });
});

describe('running text grouping, line deduplication, whole-word priority and multi-word proximity', () => {
  it('emits at most one hit per line, puts whole-word matches ahead of inside-word matches within a page, and does not cap at 50', () => {
    const page0 = makePage(0, [
      { text: 'An acrobat leaped across the beam.' },
      { text: 'One bat, two bat, three bat in one line.' },
      { text: 'Another combatant entered the room.' },
      { text: 'The bat slept under the eaves.' },
    ]);
    const group = searchPageText(page0, parseSearchQuery('bat'));
    expect(group?.count).toBe(4);
    expect(group?.hits.map((hit) => [hit.line, hit.wholeWord])).toEqual([
      [1, true],
      [3, true],
      [0, false],
      [2, false],
    ]);

    // Uncapped beyond 50 matching pages.
    const many = Array.from({ length: 75 }, (_, page) => makePage(page, [{ text: `Page ${page} mentions a lantern in the dark.` }]));
    const full = searchIndexedPages(many, parseSearchQuery('lantern'), []);
    expect(full.textPages).toHaveLength(75);
    expect(full.textCount).toBe(75);
    expect(full.textPages.map((entry) => entry.page)).toEqual(many.map((_, index) => index));
  });

  it('ranks several words as the phrase typed first, then on one line, within a passage, on the same page, and enforces exact quoted phrases', () => {
    const scattered = makePage(0, [
      { text: 'Amber light shone at the top of the steep watchtower.' },
      { text: 'Filler text one two three four five six seven eight nine ten.' },
      { text: 'Filler text eleven twelve thirteen fourteen fifteen sixteen seventeen.' },
      { text: 'Filler text eighteen nineteen twenty twenty-one twenty-two twenty-three.' },
      { text: 'Far down below, a single lantern swung in the breeze.' },
    ]);
    const near = makePage(1, [
      { text: 'The amber glow warmed the stone stairs.' },
      { text: 'Beside the door hung a small lantern.' },
    ]);
    const sameLine = makePage(2, [
      { text: 'She carried an amber iron lantern into the crypt.' },
    ]);
    const exactPhrase = makePage(3, [
      { text: 'The amber lantern flickered once.' },
    ]);

    const multi = searchIndexedPages([scattered, near, sameLine, exactPhrase], parseSearchQuery('amber lantern'), []);
    expect(multi.textPages.map((group) => [group.page, group.proximity])).toEqual([
      [3, 'phrase'],
      [2, 'same-line'],
      [1, 'near'],
      [0, 'scattered'],
    ]);
    // Multi-word snippet parts mark both matched words.
    const matchedTexts = multi.textPages[1]?.hits[0]?.parts.filter((part) => part.match).map((part) => part.text);
    expect(matchedTexts).toEqual(['amber', 'lantern']);

    const quoted = searchIndexedPages([scattered, near, sameLine, exactPhrase], parseSearchQuery('"amber lantern"'), []);
    expect(quoted.textPages.map((group) => group.page)).toEqual([3]);
  });

  it('cancels a time-sliced search immediately when its AbortSignal fires', async () => {
    const pages = Array.from({ length: 40 }, (_, page) => makePage(page, [{ text: `Line on page ${page} with lantern.` }]));
    const controller = new AbortController();
    const pending = runSlicedSearch(pages, parseSearchQuery('lantern'), [], controller.signal, 0);
    controller.abort();
    expect(await pending).toBeNull();
  });
});
