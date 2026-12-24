import { describe, expect, it } from 'vitest';
import { declarations, declarationsWithin } from '../support/stylesheet';

const NARROW_BAR = '@container asi-view (max-width: 1440px)';

describe('the book bar\'s mode switch', () => {
  it('splits its fixed track equally between its segments, over the bar\'s rule that keeps a button as wide as its label', () => {
    expect(declarations('.asi-importer .asi-book-bar .btn')).toContain('flex: none');
    expect(declarations('.asi-importer .asi-book-bar .asi-book-bar__mode .asi-segmented__option')).toContain('flex: 1 1 0');
    // The importer's button rule centres a button's label.
    expect(declarations('.asi-importer .btn:where(:not(.atlas-vtt-plugin *))')).toContain('justify-content: center');
  });
});

describe('the book bar in a narrow panel', () => {
  it('goes on in another row rather than laying its controls over each other, with Import at the end of its row', () => {
    expect(declarations('.asi-importer .asi-book-bar')).toContain('flex-wrap: wrap');
    // The page group may grow but never shrink below its buttons, whose `flex: none` would spill them over its neighbours.
    const pages = declarations('.asi-importer .asi-book-bar__pages');
    expect(pages).toContain('flex: 1 1 auto');
    expect(pages).not.toContain('min-width: 0');
    expect(declarations('.asi-importer .asi-book-bar__actions')).toEqual(expect.arrayContaining(['flex-wrap: wrap', 'justify-content: flex-end', 'margin-inline-start: auto']));
  });

  it('puts the bookmarks, the view and the ticking into its menu, which always shows, and keeps Import', () => {
    expect(declarations('.asi-importer .asi-book-bar .asi-book-bar__more')).not.toContain('display: none');
    for (const part of ['> .asi-book-marks', '> .asi-book-bar__zoom', '.asi-book-bar__tick-all']) {
      expect(declarationsWithin(NARROW_BAR, `.asi-importer .asi-book-bar--extract ${part}`)).toContain('display: none');
    }
    expect(declarationsWithin(NARROW_BAR, '.asi-importer .asi-book-bar--extract .asi-book-bar__more')).not.toContain('display: none');
    for (const kept of ['.asi-book-bar__actions', '.asi-book-bar__import', '.asi-book-bar__pages', '.asi-book-find']) {
      expect(declarationsWithin(NARROW_BAR, `.asi-importer .asi-book-bar--extract ${kept}`)).not.toContain('display: none');
    }
  });
});
