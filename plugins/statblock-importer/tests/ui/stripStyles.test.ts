import { describe, expect, it } from 'vitest';
import { declarations } from '../support/stylesheet';

describe('a list and what is open in its place', () => {
  it('lie on each other, and the one that is away takes no room, no press and no key', () => {
    expect(declarations('.asi-importer .asi-side-stage__side')).toContain('grid-area: 1/1');
    expect(declarations('.asi-importer .asi-side-stage__side[data-away]')).toEqual(expect.arrayContaining(['visibility: hidden', 'pointer-events: none']));
  });
});

describe('a statblock\'s frame on a page', () => {
  it('leaves the print under it readable where the statblock is not ticked, as every one found starts', () => {
    expect(declarations('.asi-importer .asi-book-box:not([data-included])').filter((each) => each.startsWith('background') || each.startsWith('opacity'))).toEqual([]);
  });
});
