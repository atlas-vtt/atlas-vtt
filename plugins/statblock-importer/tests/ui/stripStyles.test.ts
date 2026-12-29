import { describe, expect, it } from 'vitest';
import { declarations } from '../support/stylesheet';

describe('the statblock the strip shows', () => {
  it('keeps All right at the strip\'s top over the sheet scrolled under it, where it can be pressed', () => {
    expect(declarations('.asi-importer .asi-book-statblock__head')).toEqual(expect.arrayContaining(['position: sticky', 'top: 0', 'background: var(--background-primary)']));
  });
});

describe('a statblock\'s frame on a page', () => {
  it('leaves the print under it readable where the statblock is not ticked, as every one found starts', () => {
    expect(declarations('.asi-importer .asi-book-box:not([data-included])').filter((each) => each.startsWith('background') || each.startsWith('opacity'))).toEqual([]);
  });
});
