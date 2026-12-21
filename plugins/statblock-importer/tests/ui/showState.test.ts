import { describe, expect, it } from 'vitest';
import { LEAST_SIDE } from '../../src/read/boxEdit';
import { editBox } from '../../src/read/boxEdit';
import { NO_AREA, showReducer, type ShowAction, type ShowState } from '../../src/ui/show/showState';
import { handoutName, handoutScale, LONG_SIDE } from '../../src/ui/show/handout';
import { t } from '../../src/i18n';

const PAGE = { width: 600, height: 800 };

const run = (actions: readonly ShowAction[], from: ShowState = NO_AREA): ShowState => actions.reduce(showReducer, from);

/** A box drawn by a drag on page 2 from one point to another, `least` points the smallest side a box may have. */
const drawn = (from: { x: number; y: number }, to: { x: number; y: number }, least = 4): ShowState => run([{ type: 'start', page: 2, at: from }, { type: 'drag', at: to }, { type: 'release', at: to, size: PAGE, least }]);

describe('the box of a page to show the players', () => {
  it('is the rectangle the drag drew, of any shape, kept on its page', () => {
    expect(drawn({ x: 300, y: 100 }, { x: 100, y: 160 })).toEqual({ kind: 'boxed', page: 2, rect: [100, 100, 300, 160], held: null });
    expect(drawn({ x: 500, y: 700 }, { x: 900, y: -40 })).toEqual({ kind: 'boxed', page: 2, rect: [500, 0, 600, 700], held: null });
  });

  it('is none for a drag shorter than the least side either way', () => {
    expect(drawn({ x: 100, y: 100 }, { x: 103, y: 300 })).toEqual(NO_AREA);
    expect(drawn({ x: 100, y: 100 }, { x: 300, y: 104 }, 5)).toEqual(NO_AREA);
    expect(drawn({ x: 100, y: 100 }, { x: 300, y: 105 }, 5).kind).toBe('boxed');
  });

  it('moves and resizes as a box of any shape held by its middle or a corner, and stays where it was let go', () => {
    const boxed = drawn({ x: 100, y: 100 }, { x: 300, y: 160 });
    const held = run([{ type: 'hold', grip: 'se', at: { x: 300, y: 160 } }, { type: 'move', at: { x: 350, y: 400 } }], boxed);
    expect(held).toMatchObject({ held: { grip: 'se', from: { x: 300, y: 160 }, to: { x: 350, y: 400 } } });
    const rect = held.kind === 'boxed' && held.held ? editBox(held.rect, held.held.grip, held.held.from, held.held.to, PAGE, 'free') : null;
    expect(run([{ type: 'letGo', rect }], held)).toEqual({ kind: 'boxed', page: 2, rect: [100, 100, 350, 400], held: null });
  });

  it('lets Escape put back the box held, then drop the box, and then take nothing more', () => {
    const held = run([{ type: 'hold', grip: 'move', at: { x: 0, y: 0 } }, { type: 'move', at: { x: 50, y: 50 } }], drawn({ x: 100, y: 100 }, { x: 300, y: 160 }));
    const back = showReducer(held, { type: 'drop' });
    expect(back).toEqual({ kind: 'boxed', page: 2, rect: [100, 100, 300, 160], held: null });
    expect(showReducer(back, { type: 'drop' })).toEqual(NO_AREA);
    expect(showReducer(NO_AREA, { type: 'drop' })).toBe(NO_AREA);
  });

  it('goes as the pages turn, whether being drawn, boxed, or showing', () => {
    expect(showReducer(drawn({ x: 100, y: 100 }, { x: 300, y: 160 }), { type: 'turned' })).toEqual(NO_AREA);
    expect(run([{ type: 'start', page: 2, at: { x: 1, y: 1 } }, { type: 'turned' }])).toEqual(NO_AREA);
    expect(showReducer(showReducer(drawn({ x: 100, y: 100 }, { x: 300, y: 160 }), { type: 'show' }), { type: 'turned' })).toEqual(NO_AREA);
  });

  it('drops boxes rejected by accept on release or resize and keeps showPicture source across retry', () => {
    expect(run([
      { type: 'start', page: 2, at: { x: 10, y: 10 } },
      { type: 'drag', at: { x: 100, y: 100 } },
      { type: 'release', at: { x: 100, y: 100 }, size: PAGE, least: 4, accept: () => false },
    ])).toEqual(NO_AREA);

    const picked = showReducer(NO_AREA, {
      type: 'showPicture',
      page: 2,
      rect: [50, 60, 250, 360],
      source: { page: 2, rect: [50, 60, 250, 360], draws: [1, 3] },
    });
    expect(showReducer(picked, { type: 'failed' })).toEqual({
      kind: 'boxed',
      page: 2,
      rect: [50, 60, 250, 360],
      held: null,
      source: { page: 2, rect: [50, 60, 250, 360], draws: [1, 3] },
    });
  });

  it('is shown once while it is shown: no new box, no second show, no move; gone once shown, back if Atlas refused it', () => {
    const showing = showReducer(drawn({ x: 100, y: 100 }, { x: 300, y: 160 }), { type: 'show' });
    expect(showing).toEqual({ kind: 'showing', page: 2, rect: [100, 100, 300, 160] });
    for (const action of [{ type: 'show' }, { type: 'start', page: 1, at: { x: 0, y: 0 } }, { type: 'hold', grip: 'move', at: { x: 0, y: 0 } }, { type: 'drop' }] as const) expect(showReducer(showing, action)).toBe(showing);
    expect(showReducer(showing, { type: 'shown' })).toEqual(NO_AREA);
    expect(showReducer(showing, { type: 'failed' })).toEqual({ kind: 'boxed', page: 2, rect: [100, 100, 300, 160], held: null });
  });

  it('is not shown while it is held', () => {
    const held = run([{ type: 'hold', grip: 'move', at: { x: 0, y: 0 } }], drawn({ x: 100, y: 100 }, { x: 300, y: 160 }));
    expect(showReducer(held, { type: 'show' })).toBe(held);
  });

  it('keeps the least side of a box held as a token\'s square does', () => {
    expect(editBox([100, 100, 300, 160], 'se', { x: 300, y: 160 }, { x: 0, y: 0 }, PAGE, 'free')).toEqual([100, 100, 100 + LEAST_SIDE, 100 + LEAST_SIDE]);
  });
});

describe('the picture the players are shown', () => {
  it('is drawn at three times 100 % (four pixels a point), its long side 2,400 pixels at most', () => {
    expect(handoutScale([0, 0, 200, 100], PAGE)).toBe(4);
    expect(handoutScale([0, 0, 600, 300], PAGE)).toBe(LONG_SIDE / 600);
    expect(handoutScale([0, 0, 300, 800], PAGE) * 800).toBe(LONG_SIDE);
  });

  it('is never drawn sharper than a page of its size is rendered', () => {
    // A page of 48 million square points renders at half a pixel a point, at most twelve million pixels.
    const poster = { width: 6000, height: 8000 };
    expect(handoutScale([0, 0, 100, 100], poster)).toBe(0.5);
  });

  it('is named by the book and the page as the reader shows the page', () => {
    expect(handoutName('Deep Dwellers', 3)).toBe(t('reader.show.name', { book: 'Deep Dwellers', page: 4 }));
    expect(handoutName('Deep Dwellers', 3)).toBe('Deep Dwellers, page 4');
  });
});
