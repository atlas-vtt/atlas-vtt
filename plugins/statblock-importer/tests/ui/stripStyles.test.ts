import { describe, expect, it } from 'vitest';
import { declarations } from '../support/stylesheet';

describe('the statblock the strip shows', () => {
  it('keeps All right at the strip\'s top over the sheet scrolled under it, where it can be pressed', () => {
    expect(declarations('.asi-importer .asi-book-statblock__head')).toEqual(expect.arrayContaining(['position: sticky', 'top: 0', 'background: var(--background-primary)']));
  });
});

describe('a statblock\'s box on a page', () => {
  it('offers its art only while the pointer has come over it and lights it, not to a page shown under a pointer that stood still or to a hover on the strip', () => {
    expect(declarations('.asi-importer .asi-book-box[data-hovered]:hover .asi-book-box__actions')).toEqual(expect.arrayContaining(['opacity: 1', 'pointer-events: auto']));
    expect(declarations('.asi-importer .asi-book-box:hover .asi-book-box__actions')).toEqual([]);
  });
});
