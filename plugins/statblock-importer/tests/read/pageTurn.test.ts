import { describe, expect, it } from 'vitest';
import { viewOf } from '../../src/read/spreads';
import { pageViewReducer, type PageView, type PageViewAction } from '../../src/ui/read/pageView';
import { drawsLeaf, HELD_TURN_MS, pageTurnOf, soundDue, SOUND_GAP_MS, type PageTurn, type TurnView } from '../../src/read/pageTurn';
import { paperTone } from '../../src/ui/read/paperTone';
import { STRIPS, stripAngles } from '../../src/ui/read/leafShape';

const book = {};
/** Four pages: spreads [0], [1, 2], [3]. */
const at = (view: number, parts: Partial<TurnView> = {}): TurnView => ({ book, pageCount: 4, layout: 'spread', firstPagePaired: false, view, zoom: 1, moved: 'step', ...parts });
/** Five pages, the first beside the second: spreads [0, 1], [2, 3], [4]. */
const paired = (view: number, parts: Partial<TurnView> = {}): TurnView => at(view, { pageCount: 5, firstPagePaired: true, ...parts });
const single = (view: number, parts: Partial<TurnView> = {}): TurnView => at(view, { layout: 'single', ...parts });

describe('a turn of the spread', () => {
  it('forward from the first spread: page 1 turns over, page 2 lies on its back, page 3 is uncovered, nothing lies on the left', () => {
    expect(pageTurnOf(at(0), at(1))).toEqual({ direction: 1, layout: 'spread', front: 0, back: 1, reveals: 2, under: null, lands: 'left', zoomed: false });
  });

  it('forward in the middle: the old right page turns onto the old left page, the new left page on its back', () => {
    const fivePages = (view: number): TurnView => at(view, { pageCount: 5 });
    expect(pageTurnOf(fivePages(1), fivePages(2))).toEqual({ direction: 1, layout: 'spread', front: 2, back: 3, reveals: 4, under: 1, lands: 'left', zoomed: false });
  });

  it('back from the last spread, which has no right page: the leaf uncovers page 2 and lands where no page lies', () => {
    expect(pageTurnOf(at(2), at(1))).toEqual({ direction: -1, layout: 'spread', front: 3, back: 2, reveals: 1, under: null, lands: 'right', zoomed: false });
  });

  it('back to the first spread: the old left page turns onto the old right page and shows the first page, uncovering no page', () => {
    expect(pageTurnOf(at(1), at(0))).toEqual({ direction: -1, layout: 'spread', front: 1, back: 0, reveals: null, under: 2, lands: 'right', zoomed: false });
  });
});

describe('a turn of a book whose first page has the second beside it', () => {
  it('forward from the first spread: page 2 turns over onto page 1, page 3 on its back, page 4 uncovered', () => {
    expect(pageTurnOf(paired(0), paired(1))).toEqual({ direction: 1, layout: 'spread', front: 1, back: 2, reveals: 3, under: 0, lands: 'left', zoomed: false });
  });

  it('forward onto a last page left over, which stands on the left: the leaf uncovers no page', () => {
    expect(pageTurnOf(paired(1), paired(2))).toEqual({ direction: 1, layout: 'spread', front: 3, back: 4, reveals: null, under: 2, lands: 'left', zoomed: false });
  });

  it('back from that last page, where nothing lies on the right', () => {
    expect(pageTurnOf(paired(2), paired(1))).toEqual({ direction: -1, layout: 'spread', front: 4, back: 3, reveals: 2, under: null, lands: 'right', zoomed: false });
  });
});

describe('a turn of one page', () => {
  it('forward: the old page turns away with plain paper behind it, over nothing', () => {
    expect(pageTurnOf(single(2), single(3))).toEqual({ direction: 1, layout: 'single', front: 2, back: null, reveals: 3, under: null, lands: null, zoomed: false });
  });

  it('back: the page before comes back over the old page and lies on it', () => {
    expect(pageTurnOf(single(2), single(1))).toEqual({ direction: -1, layout: 'single', front: null, back: 1, reveals: null, under: 2, lands: 'single', zoomed: false });
  });
});

describe('what is no turn', () => {
  it('a jump, even to the next spread', () => {
    expect(pageTurnOf(at(0), at(1, { moved: 'jump' }))).toBeNull();
  });

  it('a step of more than one view, and no step at all', () => {
    expect(pageTurnOf(at(0), at(2))).toBeNull();
    expect(pageTurnOf(at(1), at(1))).toBeNull();
  });

  it('a change of layout', () => {
    expect(pageTurnOf(at(1), single(2))).toBeNull();
  });

  it('a change of how the spreads pair the pages, also where it moves the view by one', () => {
    expect(pageTurnOf(at(1), at(0, { firstPagePaired: true }))).toBeNull();
    expect(pageTurnOf(at(1, { firstPagePaired: true }), at(2))).toBeNull();
  });

  it('another book, or the same book with another page count', () => {
    expect(pageTurnOf(at(0), at(1, { book: {} }))).toBeNull();
    expect(pageTurnOf(at(0), at(1, { pageCount: 6 }))).toBeNull();
  });

  it('a zoomed book still turns, and says it is zoomed', () => {
    expect(pageTurnOf(at(0, { zoom: 2 }), at(1, { zoom: 2 }))?.zoomed).toBe(true);
  });
});

describe('whether a turn draws its leaf', () => {
  const turn = pageTurnOf(at(0), at(1)) as PageTurn;
  const free = { enabled: true, reducedMotion: false, sinceLast: 1000 };

  it('does when the animation is on, motion is not reduced and the turn before is long past', () => {
    expect(drawsLeaf(turn, free)).toBe(true);
  });

  it('does not with the animation off, with reduced motion, or zoomed in', () => {
    expect(drawsLeaf(turn, { ...free, enabled: false })).toBe(false);
    expect(drawsLeaf(turn, { ...free, reducedMotion: true })).toBe(false);
    expect(drawsLeaf({ ...turn, zoomed: true }, free)).toBe(false);
  });

  it('does not for a turn right after another, as a held key sends them', () => {
    expect(drawsLeaf(turn, { ...free, sinceLast: HELD_TURN_MS - 1 })).toBe(false);
    expect(drawsLeaf(turn, { ...free, sinceLast: HELD_TURN_MS })).toBe(true);
  });
});

describe('the sound of turns', () => {
  it('plays once the gap since the last one is long enough', () => {
    expect(soundDue(1000, 1000 + SOUND_GAP_MS - 1)).toBe(false);
    expect(soundDue(1000, 1000 + SOUND_GAP_MS)).toBe(true);
    expect(soundDue(-Infinity, 0)).toBe(true);
  });
});

describe('the page view as the reducer moves it', () => {
  const opened: PageView = { page: 0, layout: 'spread', firstPagePaired: false, zoom: 1, moved: 'jump' };
  const turnBy = (view: PageView, action: PageViewAction): PageTurn | null => {
    const next = pageViewReducer(view, action);
    const of = (shown: PageView): TurnView => ({ book, pageCount: 4, layout: shown.layout, firstPagePaired: shown.firstPagePaired, view: viewOf(shown.page, shown), zoom: shown.zoom, moved: shown.moved });
    return pageTurnOf(of(view), of(next));
  };

  it('turns on a step, and not on a jump to the same spread', () => {
    expect(turnBy(opened, { type: 'step', step: 1, pageCount: 4 })?.direction).toBe(1);
    expect(turnBy(opened, { type: 'goto', page: 1, pageCount: 4 })).toBeNull();
  });

  it('turns on a step after a jump', () => {
    const jumped = pageViewReducer(opened, { type: 'goto', page: 3, pageCount: 4 });
    expect(turnBy(jumped, { type: 'step', step: -1, pageCount: 4 })?.direction).toBe(-1);
  });

  it('does not turn as the pairing changes right after a step, though the page then stands one spread back', () => {
    const stepped = pageViewReducer(opened, { type: 'step', step: 1, pageCount: 4 });
    const pairedUp = pageViewReducer(stepped, { type: 'layout', layout: 'spread', firstPagePaired: true });
    expect([stepped.moved, viewOf(stepped.page, stepped), viewOf(pairedUp.page, pairedUp)]).toEqual(['step', 1, 0]);
    expect(turnBy(stepped, { type: 'layout', layout: 'spread', firstPagePaired: true })).toBeNull();
  });
});

describe('leaf strips and paper tone', () => {
  it('builds one angle per strip and caches sampled paper tone per bitmap', () => {
    expect(stripAngles(60)).toHaveLength(STRIPS);
    const rgba = new Uint8ClampedArray(100 * 100 * 4);
    const at = (3 * 100 + 3) * 4;
    rgba[at] = 240;
    rgba[at + 1] = 230;
    rgba[at + 2] = 210;
    rgba[at + 3] = 255;
    const bitmap = { width: 100, height: 100, bitmap: null, rgba };
    expect(paperTone(bitmap)).toBe('rgb(240, 230, 210)');
    rgba[at] = 10;
    expect(paperTone(bitmap)).toBe('rgb(240, 230, 210)');
  });
});
