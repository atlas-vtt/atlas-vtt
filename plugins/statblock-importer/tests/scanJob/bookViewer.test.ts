import { describe, expect, it } from 'vitest';
import type { Rect } from '../../src/geometry/rect';
import { draftOf } from '../../src/scanJob/book/bookDraft';
import { drawnFor } from '../../src/scanJob/book/tokenName';
import { viewOf } from '../../src/read/spreads';
import { shownPages } from '../../src/ui/read/pageView';
import { initialViewer, viewerReducer, type ViewerAction, type ViewerState } from '../../src/ui/scan/book/viewerState';
import { bookPdf, fiveE } from './scanFixtures';
import { PAIRED, SINGLE, SPREAD } from '../support/paging';

function after(...actions: ViewerAction[]): ViewerState {
  return actions.reduce(viewerReducer, initialViewer());
}

function spreadOf(state: ViewerState): number {
  return viewOf(state.page, state);
}

describe('the book view', () => {
  it('turns the spreads within the book', () => {
    const steps = (step: number, count: number): ViewerAction[] => Array.from({ length: count }, () => ({ type: 'step', step, pageCount: 5 }));
    expect(spreadOf(after(...steps(1, 3)))).toBe(2);
    expect(after(...steps(1, 3)).page).toBe(3);
    expect(spreadOf(after({ type: 'step', step: -1, pageCount: 5 }))).toBe(0);
    expect(after({ type: 'goto', page: 9, pageCount: 7 })).toMatchObject({ page: 6 });
    expect(shownPages(after({ type: 'goto', page: 4, pageCount: 7 }), 7)).toEqual([3, 4]);
  });

  it('steps by one page alone, and keeps the page in view when the layout changes', () => {
    const single = after({ type: 'layout', ...SINGLE }, { type: 'step', step: 1, pageCount: 6 }, { type: 'step', step: 1, pageCount: 6 });
    expect([single.page, shownPages(single, 6)]).toEqual([2, [2]]);
    const spread = viewerReducer(single, { type: 'layout', ...SPREAD });
    expect([spread.page, shownPages(spread, 6)]).toEqual([2, [1, 2]]);
    // From the spread [1, 2], one page alone again: the page that was in view.
    expect(shownPages(viewerReducer(spread, { type: 'layout', ...SINGLE }), 6)).toEqual([2]);
    const turned = viewerReducer(spread, { type: 'step', step: 1, pageCount: 6 });
    expect([turned.page, shownPages(turned, 6), shownPages(viewerReducer(turned, { type: 'layout', ...SINGLE }), 6)]).toEqual([3, [3, 4], [3]]);
    expect(viewerReducer(single, { type: 'step', step: 9, pageCount: 6 }).page).toBe(5);
    expect(after({ type: 'step', step: -1, pageCount: 6 }, { type: 'layout', ...SPREAD }).page).toBe(0);
  });

  it('goes back to the size that fits when the layout changes, and opens on the page given', () => {
    const zoomed = after({ type: 'zoom', zoom: 3 }, { type: 'layout', ...SINGLE });
    expect(zoomed.zoom).toBe(1);
    expect(viewerReducer(zoomed, { type: 'layout', ...SINGLE })).toBe(zoomed);
    expect(initialViewer(4, 'single')).toMatchObject({ page: 4, layout: 'single' });
  });

  it('pairs the first page with the second, keeping the page in view and the zoom', () => {
    const zoomed = after({ type: 'goto', page: 2, pageCount: 6 }, { type: 'zoom', zoom: 3 });
    expect(shownPages(zoomed, 6)).toEqual([1, 2]);
    const paired = viewerReducer(zoomed, { type: 'layout', ...PAIRED });
    expect([paired.page, shownPages(paired, 6), paired.zoom]).toEqual([2, [2, 3], 3]);
    expect(viewerReducer(paired, { type: 'layout', ...PAIRED })).toBe(paired);
    expect(shownPages(viewerReducer(paired, { type: 'layout', ...SPREAD }), 6)).toEqual([1, 2]);
    expect(viewerReducer(paired, { type: 'layout', ...SINGLE }).zoom).toBe(1);
  });

  it('turns a book whose first page has the second beside it two pages at a time, a last page left over alone', () => {
    const steps = (count: number): ViewerAction[] => Array.from({ length: count }, () => ({ type: 'step', step: 1, pageCount: 5 }));
    const views = [0, 1, 2, 3].map((count) => shownPages([{ type: 'layout', ...PAIRED } as ViewerAction, ...steps(count)].reduce(viewerReducer, initialViewer()), 5));
    expect(views).toEqual([[0, 1], [2, 3], [4], [4]]);
  });

  it('shows a book of one page either way', () => {
    expect(shownPages(initialViewer(0, 'spread', false), 1)).toEqual([0]);
    expect(shownPages(initialViewer(0, 'spread', true), 1)).toEqual([0]);
    expect(viewerReducer(initialViewer(0, 'spread', true), { type: 'step', step: 1, pageCount: 1 }).page).toBe(0);
  });

  it('draws a square for a statblock\'s art, then browses again', () => {
    const picking = after({ type: 'pickArt', statblockId: 'statblock-1' }, { type: 'dragStart', page: 1, at: { x: 10, y: 10 } }, { type: 'dragMove', at: { x: 40, y: 50 } });
    expect(picking.tool).toEqual({ kind: 'crop', for: { kind: 'art', statblockId: 'statblock-1' }, drag: { page: 1, origin: { x: 10, y: 10 }, to: { x: 40, y: 50 } } });
    expect(viewerReducer(picking, { type: 'dragEnd' }).tool).toEqual({ kind: 'browse' });
  });

  it('lets go of the square first and of picking art next on Escape', () => {
    const drawing = after({ type: 'pickArt', statblockId: 'statblock-1' }, { type: 'dragStart', page: 1, at: { x: 10, y: 10 } });
    const once = viewerReducer(drawing, { type: 'cancel' });
    expect(once.tool).toEqual({ kind: 'crop', for: { kind: 'art', statblockId: 'statblock-1' }, drag: null });
    expect(viewerReducer(once, { type: 'cancel' }).tool).toEqual({ kind: 'browse' });
  });

  it('draws one token after another in the tokens mode, and browses statblocks back in theirs', () => {
    const tokens = after({ type: 'mode', mode: 'tokens' }, { type: 'dragStart', page: 2, at: { x: 0, y: 0 } }, { type: 'dragEnd' });
    expect(tokens.tool).toEqual({ kind: 'crop', for: { kind: 'token' }, drag: null });
    expect(viewerReducer(tokens, { type: 'cancel' })).toBe(tokens);
    expect(viewerReducer(tokens, { type: 'mode', mode: 'statblocks' }).tool).toEqual({ kind: 'browse' });
  });

  it('draws the box of a missed statblock once, then browses again; Escape lets go of the box, then of the tool', () => {
    const drawing = after({ type: 'mode', mode: 'tokens' }, { type: 'addBox' }, { type: 'dragStart', page: 3, at: { x: 20, y: 30 } }, { type: 'dragMove', at: { x: 220, y: 330 } });
    expect([drawing.mode, drawing.tool]).toEqual(['statblocks', { kind: 'box', partOf: null, drag: { page: 3, origin: { x: 20, y: 30 }, to: { x: 220, y: 330 } } }]);
    expect(viewerReducer(drawing, { type: 'dragEnd' }).tool).toEqual({ kind: 'browse' });
    const once = viewerReducer(drawing, { type: 'cancel' });
    expect(once.tool).toEqual({ kind: 'box', partOf: null, drag: null });
    expect(viewerReducer(once, { type: 'cancel' }).tool).toEqual({ kind: 'browse' });
    expect(viewerReducer(drawing, { type: 'step', step: 1, pageCount: 8 }).tool).toEqual({ kind: 'box', partOf: null, drag: null });
    expect(viewerReducer(once, { type: 'mode', mode: 'tokens' }).tool).toEqual({ kind: 'crop', for: { kind: 'token' }, drag: null });
  });

  it('keeps the box tool of a part of a statblock through a turn of the pages, and puts it down once its box is drawn, the statblock picked', () => {
    const adding = after({ type: 'select', id: 'goblin' }, { type: 'addBox', partOf: 'goblin' }, { type: 'step', step: 1, pageCount: 8 });
    expect(adding.tool).toEqual({ kind: 'box', partOf: 'goblin', drag: null });
    const drawn = viewerReducer(viewerReducer(adding, { type: 'dragStart', page: 1, at: { x: 5, y: 5 } }), { type: 'boxed', id: 'goblin' });
    expect([drawn.tool, drawn.shown, drawn.picked]).toEqual([{ kind: 'browse' }, 'goblin', true]);
  });

  it('puts the frame of a statblock back on Escape while its edge is held, then lets go of the pick', () => {
    const held = after({ type: 'select', id: 'goblin' }, { type: 'editStart', of: { kind: 'frame', statblockId: 'goblin', part: 0 }, page: 0, grip: 's', rect: [10, 10, 60, 60], at: { x: 30, y: 60 } }, { type: 'editMove', at: { x: 30, y: 90 } });
    const back = viewerReducer(held, { type: 'cancel' });
    expect([back.edit, back.picked]).toEqual([null, true]);
    expect(viewerReducer(back, { type: 'cancel' }).picked).toBe(false);
  });

  it('zooms within its bounds and keeps the zoom from one spread to the next', () => {
    const zoomed = after({ type: 'zoom', zoom: 3 }, { type: 'step', step: 1, pageCount: 8 });
    expect([zoomed.zoom, spreadOf(zoomed)]).toEqual([3, 1]);
    expect(viewerReducer(zoomed, { type: 'zoom', zoom: 0.2 }).zoom).toBe(1);
    expect(viewerReducer(zoomed, { type: 'zoom', zoom: 3 })).toBe(zoomed);
  });

  it('holds a square while it is moved, lets go of it when it is let go, and puts it back on Escape', () => {
    const held = after({ type: 'editStart', of: { kind: 'token', id: 't1' }, page: 2, grip: 'se', rect: [10, 10, 60, 60], at: { x: 60, y: 60 } }, { type: 'editMove', at: { x: 90, y: 75 } });
    expect(held.edit).toEqual({ of: { kind: 'token', id: 't1' }, page: 2, grip: 'se', rect: [10, 10, 60, 60], from: { x: 60, y: 60 }, to: { x: 90, y: 75 } });
    expect(viewerReducer(held, { type: 'editEnd' }).edit).toBeNull();
    const escaped = viewerReducer(held, { type: 'cancel' });
    expect([escaped.edit, escaped.tool]).toEqual([null, held.tool]);
    expect(viewerReducer(escaped, { type: 'editMove', at: { x: 0, y: 0 } })).toBe(escaped);
    expect(viewerReducer(held, { type: 'step', step: 1, pageCount: 8 }).edit).toBeNull();
  });

  it('drops a square half drawn when the spread turns', () => {
    const turned = after({ type: 'mode', mode: 'tokens' }, { type: 'dragStart', page: 2, at: { x: 0, y: 0 } }, { type: 'step', step: 1, pageCount: 8 });
    expect(turned.tool).toEqual({ kind: 'crop', for: { kind: 'token' }, drag: null });
  });

  it('keeps picking a statblock\'s art while the pages turn, so its square is drawn on another page', () => {
    const art = { kind: 'crop', for: { kind: 'art', statblockId: 'statblock-1' }, drag: null };
    const picking = after({ type: 'goto', page: 1, pageCount: 9 }, { type: 'pickArt', statblockId: 'statblock-1' });
    const turned = [
      viewerReducer(picking, { type: 'step', step: 1, pageCount: 9 }),
      viewerReducer(picking, { type: 'step', step: -1, pageCount: 9 }),
      viewerReducer(picking, { type: 'goto', page: 7, pageCount: 9 }),
      viewerReducer(picking, { type: 'layout', ...SINGLE }),
    ];
    for (const state of turned) expect(state.tool).toEqual(art);
    const far = viewerReducer(picking, { type: 'goto', page: 7, pageCount: 9 });
    const drawing = viewerReducer(viewerReducer(far, { type: 'dragStart', page: 7, at: { x: 5, y: 5 } }), { type: 'dragMove', at: { x: 50, y: 50 } });
    expect(drawing.tool).toEqual({ ...art, drag: { page: 7, origin: { x: 5, y: 5 }, to: { x: 50, y: 50 } } });
    expect(viewerReducer(drawing, { type: 'dragEnd' }).tool).toEqual({ kind: 'browse' });
  });

  it('keeps drawing tokens and a statblock\'s box while the pages turn, and Escape still lets go after a turn', () => {
    const tokens = after({ type: 'mode', mode: 'tokens' }, { type: 'step', step: 1, pageCount: 9 }, { type: 'step', step: 1, pageCount: 9 });
    expect(tokens.tool).toEqual({ kind: 'crop', for: { kind: 'token' }, drag: null });
    const box = after({ type: 'addBox' }, { type: 'goto', page: 6, pageCount: 9 });
    expect(box.tool).toEqual({ kind: 'box', partOf: null, drag: null });
    expect(viewerReducer(box, { type: 'cancel' }).tool).toEqual({ kind: 'browse' });
    const art = after({ type: 'pickArt', statblockId: 'statblock-2' }, { type: 'step', step: 1, pageCount: 9 });
    expect(viewerReducer(art, { type: 'cancel' }).tool).toEqual({ kind: 'browse' });
  });
});

describe('a new token\'s name', () => {
  const draft = draftOf(bookPdf('f00d', 'B.pdf', 4), [
    { ...fiveE(2, 'Wolf'), rect: [36, 400, 300, 700] },
    { ...fiveE(2, 'Dire Wolf'), id: 'statblock-2b', rect: [320, 100, 580, 400] },
  ], { templateId: null, createMode: 'new', folder: 'B' });

  it('is that of the statblock next on its page, which it is drawn for, where there is one', () => {
    const name = (page: number, rect: Rect): string | null => drawnFor(draft, { page, rect })?.name ?? null;
    expect([name(2, [40, 300, 140, 400]), name(2, [330, 20, 430, 90]), name(2, [40, 720, 140, 780]), name(3, [0, 0, 50, 50])]).toEqual(['Wolf', 'Dire Wolf', null, null]);
    const unnamed = { ...draft, statblocks: draft.statblocks.flatMap((each) => (each.fields.name === 'Wolf' ? [{ ...each, id: 'empty', fields: {}, rect: [each.rect[0], each.rect[1] - 1, each.rect[2], each.rect[3]] as const }, each] : [each])) };
    expect(drawnFor(unnamed, { page: 2, rect: [40, 300, 140, 400] })?.name, 'a box nothing was read in is passed over').toBe('Wolf');
    expect(draft.statblocks.find(({ id }) => id === drawnFor(draft, { page: 2, rect: [40, 300, 140, 400] })?.id)?.fields.name).toBe('Wolf');
  });
});
