import { describe, expect, it } from 'vitest';
import { pageTurnOf, type TurnView } from '../../src/read/pageTurn';
import { leafView, riseOf, type LeafView, type Room } from '../../src/ui/read/leafDepth';
import { fadeFrames, leafExtent } from '../../src/ui/read/leafFrames';
import { leafPages, leafPlan, leafReach, type LeafPlan, type SlotGeometry } from '../../src/ui/read/leafPlan';
import { stripAngles } from '../../src/ui/read/leafShape';

/**
 * Where a turning leaf is drawn: it rises toward the reader, so it is seen taller than its page, and as deep as the
 * room around the pages allows, never past it.
 */

const book = {};
const view = (layout: 'spread' | 'single', at: number): TurnView => ({ book, pageCount: 9, layout, firstPagePaired: false, view: at, zoom: 1, moved: 'step' });
/** Slots of a panel in the pages' shape, 560 px high, as a letter page fits them. */
const geometry: SlotGeometry = { slotWidth: 420, slotHeight: 560, spine: 2, pageSize: () => ({ width: 420, height: 543.5 }) };

function fail(): never {
  throw new Error('no turn');
}

const plans: [string, LeafPlan][] = [
  ['two pages forward', leafPlan(pageTurnOf(view('spread', 1), view('spread', 2)) ?? fail(), geometry)],
  ['two pages back', leafPlan(pageTurnOf(view('spread', 2), view('spread', 1)) ?? fail(), geometry)],
  ['one page forward', leafPlan(pageTurnOf(view('single', 3), view('single', 4)) ?? fail(), geometry)],
  ['one page back', leafPlan(pageTurnOf(view('single', 4), view('single', 3)) ?? fail(), geometry)],
];

const AMPLE: Room = { above: 400, below: 400, left: 400, right: 400 };

/** The angles a turn passes through, finely. */
const along = (plan: LeafPlan): number[] => Array.from({ length: 361 }, (_, at) => plan.from + ((plan.to - plan.from) * at) / 360);

/** How far the leaf reaches past its pages over a whole turn seen from `view`, on each side. */
function overOf(plan: LeafPlan, view: LeafView): Room {
  const pages = leafPages(plan);
  const over = { above: 0, below: 0, left: 0, right: 0 };
  for (const angle of along(plan)) {
    const seen = leafExtent(plan, stripAngles(angle, Math.max(plan.from, plan.to)), view);
    over.above = Math.max(over.above, pages.top - seen.top);
    over.below = Math.max(over.below, seen.top + seen.height - (pages.top + pages.height));
    over.left = Math.max(over.left, pages.left - seen.left);
    over.right = Math.max(over.right, seen.left + seen.width - (pages.left + pages.width));
  }
  return over;
}

describe('a turning leaf seen from the reader', () => {
  for (const [name, plan] of plans) {
    it(`rises toward the reader: never shorter than its page, taller standing, ${name}`, () => {
      const view = leafView(AMPLE, plan);
      const pages = leafPages(plan);
      const seen = along(plan).map((angle) => leafExtent(plan, stripAngles(angle, Math.max(plan.from, plan.to)), view));
      expect(Math.max(...seen.map((box) => box.top))).toBeLessThanOrEqual(pages.top + 1e-9);
      expect(Math.min(...seen.map((box) => box.top + box.height))).toBeGreaterThanOrEqual(pages.top + pages.height - 1e-9);
      const standing = leafExtent(plan, stripAngles(90, Math.max(plan.from, plan.to)), view);
      expect(pages.top - standing.top).toBeGreaterThan(20);
    });

    it(`with ample room is seen from nine leaf widths over the pages' middle, rising an eighth of half their height, ${name}`, () => {
      const view = leafView(AMPLE, plan);
      expect(view.perspective).toBeCloseTo(9 * leafReach(plan));
      expect(view.originY).toBeCloseTo(280);
      const rise = riseOf(view, plan);
      expect([rise.above, rise.below].map((pixels) => Math.round(pixels * 100) / 100)).toEqual([33.97, 33.97]);
    });

    it(`stays inside the room it has, however little, ${name}`, () => {
      const rooms: Room[] = [
        { above: 12, below: 400, left: 400, right: 400 },
        { above: 400, below: 5, left: 400, right: 400 },
        { above: 400, below: 400, left: 3, right: 3 },
        { above: 30, below: 30, left: 30, right: 30 },
      ];
      for (const room of rooms) {
        const over = overOf(plan, leafView(room, plan));
        const fits = (['above', 'below', 'left', 'right'] as const).every((side) => over[side] <= Math.max(0, room[side] - 2) + 1e-6);
        expect(fits, JSON.stringify({ room, over })).toBe(true);
      }
    });
  }

  it('is seen flat where its pages touch the view above and below', () => {
    const [, plan] = plans[0] ?? fail();
    const view = leafView({ above: 0, below: 1, left: 50, right: 50 }, plan);
    expect(view.perspective).toBe(Number.POSITIVE_INFINITY);
    expect(Math.max(...Object.values(overOf(plan, view)))).toBeLessThan(1e-9);
  });

  it('with room on one side only rises there, seen from level with the other edge: a page over the whole view', () => {
    const [, plan] = plans[0] ?? fail();
    const view = leafView({ above: 70, below: 0, left: 50, right: 50 }, plan);
    expect(view.originY).toBeCloseTo(leafPages(plan).top + leafPages(plan).height);
    const rise = riseOf(view, plan);
    expect([Math.round(rise.above * 100) / 100, rise.below]).toEqual([33.97, 0]);
  });

  it('rises on each side as far as its room there allows, short of the nearest eye', () => {
    const [, plan] = plans[0] ?? fail();
    const rise = riseOf(leafView({ above: 12, below: 60, left: 400, right: 400 }, plan), plan);
    expect([rise.above, rise.below].map((pixels) => Math.round(pixels * 100) / 100)).toEqual([10, 33.97]);
  });

  it('turns one page about its left edge no further than edge on, nothing of it left of the page, and is gone by then', () => {
    for (const [, plan] of plans.slice(2)) {
      const view = leafView(AMPLE, plan);
      const pages = leafPages(plan);
      const upright = plan.from === 90 ? 0 : -1;
      const seen = along(plan).map((angle) => leafExtent(plan, stripAngles(angle, 90), view));
      expect(Math.min(...seen.map((box) => box.left))).toBeGreaterThanOrEqual(pages.left - 1e-6);
      expect(seen.at(upright)?.width).toBeLessThan(1e-6);
      expect(fadeFrames(plan).at(upright)?.opacity).toBe(0);
    }
  });

  it('lies whole on the page as one page starts to turn, and as it lies back down', () => {
    const [forward, back] = [plans[2]?.[1] ?? fail(), plans[3]?.[1] ?? fail()];
    expect([fadeFrames(forward)[0]?.opacity, fadeFrames(back).at(-1)?.opacity]).toEqual([1, 1]);
  });
});
