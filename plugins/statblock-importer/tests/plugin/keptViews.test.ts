import { describe, expect, it } from 'vitest';
import { KeptViews } from '../../src/plugin/keptViews';

describe('what a book\'s view leaves for the next', () => {
  it('keeps its zoom, side panel, side list and contents view for every next view, and its tool and page only for the view the book moves into', () => {
    const views = new KeptViews();
    const first = views.next('a');
    Object.assign(first, { zoom: 2, side: false, list: 'bookmarks', contentsView: { kind: 'pages' }, tool: 'tokens', page: 14 });
    views.moved('a');
    expect(views.next('a')).toEqual({ zoom: 2, side: false, list: 'bookmarks', contentsView: { kind: 'pages' }, tool: 'tokens', page: 14 });
    expect(views.next('a')).toEqual({ zoom: 2, side: false, list: 'bookmarks', contentsView: { kind: 'pages' }, tool: null, page: null });
    expect(views.next('b')).toEqual({ zoom: null, side: null, list: null, contentsView: null, tool: null, page: null });
  });

  it('starts a view opened at a place on its page, once', () => {
    const views = new KeptViews();
    views.startAt('a~2', 30);
    expect([views.next('a~2').page, views.next('a~2').page]).toEqual([30, null]);
  });

  it('drops a closed further view\'s kept state on forget', () => {
    const views = new KeptViews();
    Object.assign(views.next('a~2'), { zoom: 1.75, side: false, tool: 'tokens', page: 9 });
    views.forget('a~2');
    expect(views.next('a~2')).toEqual({ zoom: null, side: null, list: null, contentsView: null, tool: null, page: null });
  });
});
