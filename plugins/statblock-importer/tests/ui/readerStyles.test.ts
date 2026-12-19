import { describe, expect, it } from 'vitest';
import { declarations } from '../support/stylesheet';

describe('the reader\'s stylesheet', () => {
  it('sets the page\'s text unseen and selectable over a page that is not, and takes the other page\'s text out of a selection under way', () => {
    expect(declarations('.asi-importer .asi-book-page')).toContain('user-select: none');
    const span = declarations('.asi-importer .asi-reader-text__span');
    expect(span).toEqual(expect.arrayContaining(['color: transparent', 'user-select: text', 'white-space: pre']));
    expect(declarations('.asi-importer .asi-reader-page[data-locked] .asi-reader-text__span')).toContain('user-select: none');
    // Font sizes are shares of the page's height (`cqh`), so the layer needs the page as its container.
    expect(declarations('.asi-importer .asi-reader-text')).toContain('container-type: size');
  });

  it('gives every highlight colour its own ground, on the page and in a popover\'s dots', () => {
    for (const color of ['yellow', 'green', 'blue', 'pink', 'purple']) {
      expect(declarations(`.asi-importer .asi-reader-mark[data-color=${color}]`).some((each) => each.startsWith('background:'))).toBe(true);
      expect(declarations(`.asi-importer .asi-reader-popover__color[data-color=${color}]`).some((each) => each.startsWith('background:'))).toBe(true);
    }
  });

  it('gives each of the side panel\'s lists the room its name needs, inset less than a button, so the last keeps clear of the edge', () => {
    expect(declarations('.asi-importer .asi-reader-side__tabs .asi-segmented__option')).toEqual(expect.arrayContaining(['flex: 1 1 auto', 'padding-inline: 4px']));
  });

  it('lays the side panel over the pages in a compact panel, as `usePanelLayout` tells it, rather than beside them', () => {
    expect(declarations('.asi-importer .asi-reader[data-compact][data-side] .asi-reader__main')).toContain('grid-template-columns: [pages-start] minmax(0, 1fr) [pages-end]');
    expect(declarations('.asi-importer .asi-reader[data-compact] .asi-reader-side')).toContain('position: absolute');
  });

  it('lays what an import made flat on the token panel, a panel being no card\'s ground', () => {
    expect(declarations('.asi-importer .asi-reader-end.asi-token-side .asi-scan-card')).toEqual(expect.arrayContaining(['border: 0', 'background: none', 'box-shadow: none']));
  });
});
