import { describe, expect, it } from 'vitest';
import { KeptViews } from '../../src/plugin/keptViews';

describe('what a book\'s view leaves for the next', () => {
  it('keeps its zoom and side panel for every next view, and its tool only for the view the book moves into', () => {
    const views = new KeptViews();
    const first = views.next('a');
    Object.assign(first, { zoom: 2, side: false, tool: 'tokens' });
    views.moved('a');
    expect(views.next('a')).toEqual({ zoom: 2, side: false, tool: 'tokens' });
    expect(views.next('a')).toEqual({ zoom: 2, side: false, tool: null });
    expect(views.next('b')).toEqual({ zoom: null, side: null, tool: null });
  });
});
