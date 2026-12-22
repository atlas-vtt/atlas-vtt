import { describe, expect, it } from 'vitest';
import { bookmarkRibbon, RIBBON_SHADOW, ribbonSide, ribbonSideOf } from '../../src/read/bookmarkRibbon';
import { pageMarks } from '../../src/ui/read/leafMarks';
import type { Highlight } from '../../src/read/readerTypes';
import { viewCount, viewSlots, type Paging } from '../../src/read/spreads';
import { PAIRED, SINGLE, SPREAD } from '../support/paging';

const LETTER = { width: 612, height: 792 };
const A4 = { width: 595, height: 842 };
const LANDSCAPE = { width: 792, height: 612 };

const SAMPLE_HIGHLIGHT: Highlight = {
  id: 'h1',
  page: 2,
  rects: [[100, 120, 260, 136]],
  text: 'Open the gate',
  color: 'yellow',
  createdAt: 1,
};

describe('bookmark ribbon placement and geometry', () => {
  it('places the ribbon on the outer top corner for single pages and both sides of a two-page spread', () => {
    expect([ribbonSide(SINGLE, 0), ribbonSide(SINGLE, 1), ribbonSide(SINGLE, 2)]).toEqual(['right', 'right', 'right']);
    expect([ribbonSide(SPREAD, 0), ribbonSide(SPREAD, 1), ribbonSide(SPREAD, 2), ribbonSide(SPREAD, 3)]).toEqual(['right', 'left', 'right', 'left']);
    expect([ribbonSide(PAIRED, 0), ribbonSide(PAIRED, 1), ribbonSide(PAIRED, 2), ribbonSide(PAIRED, 3)]).toEqual(['left', 'right', 'left', 'right']);
    expect([ribbonSideOf('single'), ribbonSideOf('right'), ribbonSideOf('left')]).toEqual(['right', 'right', 'left']);
  });

  it('puts the ribbon a turning leaf paints in the corner of the slot the page stands in, however the spreads pair', () => {
    const slotOf = (page: number, pageCount: number, paging: Paging): 'left' | 'right' => {
      for (let view = 0; view < viewCount(pageCount, paging); view++) {
        const slots = viewSlots(view, pageCount, paging);
        if (slots[0] === page) return 'left';
        if (slots[1] === page) return 'right';
      }
      throw new Error(`page ${page} is in no view`);
    };
    for (const paging of [SPREAD, PAIRED]) {
      for (const pageCount of [1, 2, 5, 6]) {
        for (let page = 0; page < pageCount; page++) expect(ribbonSide(paging, page), `page ${page} of ${pageCount}`).toBe(ribbonSideOf(slotOf(page, pageCount, paging)));
      }
    }
  });

  it('mirrors left and right ribbons symmetrically and stays clear of the outer page corner', () => {
    const left = bookmarkRibbon(LETTER, 'left');
    const right = bookmarkRibbon(LETTER, 'right');
    expect(left.y).toBe(0);
    expect(right.y).toBe(0);
    expect(left.width).toBeCloseTo(right.width, 6);
    expect(left.height).toBeCloseTo(right.height, 6);
    expect(left.notch).toBeCloseTo(right.notch, 6);
    // Outer insets match symmetrically about the horizontal centre of the page.
    expect(left.x).toBeCloseTo(LETTER.width - (right.x + right.width), 6);
    // Clear of the page's outer rounded corner (~15.5 px at 1x) and strictly inside page bounds.
    expect(left.x).toBeGreaterThan(30);
    expect(right.x + right.width).toBeLessThan(LETTER.width - 30);
    expect(left.bounds).toEqual([left.x, 0, left.x + left.width, left.height]);
    expect(right.bounds).toEqual([right.x, 0, right.x + right.width, right.height]);
  });

  it('scales proportionally with page dimensions and keeps physical size consistent on landscape pages', () => {
    const letter = bookmarkRibbon(LETTER, 'right');
    const a4 = bookmarkRibbon(A4, 'right');
    const landscape = bookmarkRibbon(LANDSCAPE, 'right');
    expect(a4.width / A4.width).toBeCloseTo(letter.width / LETTER.width, 6);
    expect(landscape.width).toBeCloseTo(letter.width, 6);
    expect(landscape.height).toBeCloseTo(letter.height, 6);
    expect(landscape.x).toBeGreaterThan(letter.x);
  });

  it('builds a closed organic swallowtail SVG path starting flush at the top edge', () => {
    const ribbon = bookmarkRibbon(LETTER, 'right');
    expect(ribbon.path.startsWith(`M ${Math.round(ribbon.x * 1000) / 1000} 0 `)).toBe(true);
    expect(ribbon.path.endsWith(' Z')).toBe(true);
    // Five quadratic segments: right tip, right notch curve, inner cleft, left notch curve, left tip.
    expect(ribbon.path.match(/ Q /g)).toHaveLength(5);
    expect(RIBBON_SHADOW.reach).toBeGreaterThan(RIBBON_SHADOW.blur);
  });
});

describe('pageMarks with bookmark ribbons', () => {
  it('returns null when a page has neither highlights nor a bookmark', () => {
    expect(pageMarks({ highlights: [SAMPLE_HIGHLIGHT], bookmarks: [1] }, 3, LETTER, SPREAD)).toBeNull();
  });

  it('includes the ribbon alone for a bookmarked page without highlights, matching its spread side', () => {
    const left = pageMarks({ highlights: [], bookmarks: [1] }, 1, LETTER, SPREAD);
    const right = pageMarks({ highlights: [], bookmarks: [2] }, 2, LETTER, SPREAD);
    const single = pageMarks({ highlights: [], bookmarks: [1] }, 1, LETTER, SINGLE);
    expect(left?.drawn).toEqual([]);
    expect(left?.ribbon).toEqual(bookmarkRibbon(LETTER, 'left'));
    expect(right?.ribbon).toEqual(bookmarkRibbon(LETTER, 'right'));
    expect(single?.ribbon).toEqual(bookmarkRibbon(LETTER, 'right'));
    expect(pageMarks({ highlights: [], bookmarks: [0] }, 0, LETTER, PAIRED)?.ribbon).toEqual(bookmarkRibbon(LETTER, 'left'));
  });

  it('carries both highlights and bookmark ribbon together when a page has both', () => {
    const marks = pageMarks({ highlights: [SAMPLE_HIGHLIGHT], bookmarks: [2] }, 2, LETTER, SPREAD);
    expect(marks?.drawn).toHaveLength(1);
    expect(marks?.ribbon).toEqual(bookmarkRibbon(LETTER, 'right'));
    expect(marks?.width).toBe(LETTER.width);
  });
});
