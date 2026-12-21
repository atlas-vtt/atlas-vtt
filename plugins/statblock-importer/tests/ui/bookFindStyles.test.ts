import { describe, expect, it } from 'vitest';
import { FOUND_FADE_MS, FOUND_HOLD_MS } from '../../src/ui/read/find/useFoundMarks';
import { declarations } from '../support/stylesheet';

/** The search's rules in the stylesheet that its code counts on, and the looks it must not have. */

const HIT = '.asi-importer .asi-book-find__hit';

describe('the search\'s list in the stylesheet', () => {
  it('gives a result no look of its own under the pointer and no stroke at its side: the active result alone has a ground', () => {
    expect(declarations(`${HIT}:hover`)).toEqual([]);
    for (const part of ['::before', '::after']) expect(declarations(`${HIT}[aria-selected=true]${part}`)).toEqual([]);
    const active = declarations(`${HIT}[aria-selected=true]`);
    expect(active.filter((each) => each.startsWith('background'))).toEqual(['background: color-mix(in oklch, var(--mono-100) 12%, transparent)']);
    expect(active.some((each) => /^(border|outline|box-shadow)/.test(each))).toBe(false);
  });
});

describe('the marks of a result gone to in the stylesheet', () => {
  it('fade by opacity over the time the code keeps them, and stand still without motion', () => {
    const fade = declarations('.asi-importer .asi-reader-found-fade');
    expect(fade).toContain(`animation: asi-reader-found ${FOUND_HOLD_MS + FOUND_FADE_MS}ms linear both`);
    expect(fade).toContain('animation: none');
  });
});
