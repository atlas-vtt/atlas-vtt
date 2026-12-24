import { describe, expect, it } from 'vitest';
import { shownLayout } from '../../src/ui/panel/shownLayout';

describe('the layout a book\'s panel shows', () => {
  it('is one page where the panel is too narrow for two, and the book\'s own choice where it is not', () => {
    expect(shownLayout('spread', true, false)).toBe('single');
    expect(shownLayout('spread', false, false)).toBe('spread');
    expect(shownLayout('single', false, false)).toBe('single');
  });

  it('stays the book\'s own in Zen mode at any width, also while a tool gives the panel its frame', () => {
    expect(shownLayout('spread', true, true)).toBe('spread');
    expect(shownLayout('single', true, true)).toBe('single');
  });
});
