import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import '../../styles/importer.scss';
import type { PageLayout } from '../../src/read/spreads';
import { THEME, type Box } from '../support/bookOnlyPanel';
import { hugging, MAP } from '../support/hugPanel';
import { near, screenPixels } from '../support/screenPixels';
import type { MountedSpread } from './pageTurnScene';
import { beside, changed, freeEdgeBox, holdAt, leafBox, openBook, pagesOf, VIEW, type TurnPlace } from './turnViews';

/**
 * A page turned with a leaf rises toward the reader, as far as the Atlas view leaves it room: drawn taller than its
 * page while it stands, never cut by the view, and with room all round as deep as a page turned in a book. One page
 * turning over its left edge draws nothing left of it. The pages and the panel keep their corners through the turn.
 */

let mounted: MountedSpread | null = null;

// The size of the page the tests run in: a larger view is scaled down to it, and a leaf turning in 3D is resampled
// unlike the flat pages then, which a comparison of their pixels would take for a change of the corners.
beforeAll(async () => {
  await page.viewport(VIEW.width, VIEW.height);
  // A floating panel's edge is drawn from Obsidian's `--mono-100`: with it the panel's corners are as in the app.
  document.body.style.cssText = `${THEME} --mono-100: #fff; margin: 0; background: rgb(${MAP.join(' ')})`;
});

afterEach(() => {
  mounted?.unmount();
  mounted = null;
  document.body.replaceChildren();
});

const SHARES = [0, 0.15, 0.3, 0.5, 0.7, 0.85, 1];
const SHAPES: [PageLayout, number][] = [['spread', 3], ['single', 2]];
const PLACES: TurnPlace[] = ['zen, ample room', 'zen, near the top', 'zen, in the corner', 'floating, at the top', 'floating with a tool on, at the bottom', 'full'];
const named = (layout: PageLayout, step: 1 | -1): string => `${layout === 'single' ? 'one page' : 'two pages'} ${step === 1 ? 'forward' : 'back'}`;

describe('a leaf rising toward the reader', () => {
  for (const [layout, at] of SHAPES) {
    for (const step of [1, -1] as const) {
      it(`is drawn at least as tall as its page while it turns, and taller standing, ${named(layout, step)}`, async () => {
        const book = await openBook('zen, ample room', layout, at);
        mounted = book.spread;
        const pages = pagesOf(book.area);
        book.spread.dispatch({ type: 'step', step, pageCount: 12 });
        const risen: number[] = [];
        for (const share of [0.15, 0.3, 0.5]) {
          await holdAt(share);
          const edge = freeEdgeBox();
          const said = JSON.stringify({ share, edge, pages });
          expect(edge[1], said).toBeLessThanOrEqual(pages[1] + 0.5);
          expect(edge[3], said).toBeGreaterThanOrEqual(pages[3] - 0.5);
          risen.push(pages[1] - edge[1]);
        }
        expect(Math.max(...risen), JSON.stringify(risen)).toBeGreaterThan(8);
      });
    }
  }
});

describe('a page turned, held along its turn', () => {
  for (const place of PLACES) {
    for (const [layout, at] of SHAPES) {
      for (const step of [1, -1] as const) {
        it(`draws its leaf inside the view, ${named(layout, step)}, ${place}`, async () => {
          const book = await openBook(place, layout, at);
          mounted = book.spread;
          const pages = pagesOf(book.area);
          const before = layout === 'single' ? await beside(pages[0] - 60, pages[0] - 2, pages) : [];
          book.spread.dispatch({ type: 'step', step, pageCount: 12 });
          const reach: Box[] = [];
          for (const share of SHARES) {
            await holdAt(share);
            reach.push(leafBox());
            if (layout === 'single') expect(changed(await beside(pages[0] - 60, pages[0] - 2, pages), before), `${share}: pixels left of the page that changed`).toBe(0);
          }
          const [left, top, right, bottom] = [Math.min(...reach.map((each) => each[0])), Math.min(...reach.map((each) => each[1])), Math.max(...reach.map((each) => each[2])), Math.max(...reach.map((each) => each[3]))];
          const said = JSON.stringify({ leaf: [left, top, right, bottom], pages });
          expect([left >= 0, top >= 0, right <= VIEW.width, bottom <= VIEW.height], said).toEqual([true, true, true, true]);
          if (place === 'zen, ample room') {
            // As deep as nine leaf widths' perspective shows it: an eighth of half the page's height above and below.
            const rise = (pages[3] - pages[1]) / 16;
            expect(pages[1] - top, said).toBeGreaterThan(rise - 4);
            expect(pages[1] - top, said).toBeLessThan(rise + 1);
          }
        });
      }
    }
  }
});

/** The pages' corner: the square a page's rounding cuts in, as wide as the radius the stylesheet gives it (12 px here). */
const CORNER = 12;

/**
 * How many pixels of each corner square of each of `boxes` are not the map: a rounded corner leaves the map in about
 * 31 of its 144, fewer counting those its smoothed edge only touches, a square one in none.
 */
async function boxCorners(boxes: Element[]): Promise<number[]> {
  const pixel = await screenPixels();
  return boxes.flatMap((each) => {
    const { left, top, right, bottom } = each.getBoundingClientRect();
    return [[left, top, 1, 1], [right, top, -1, 1], [left, bottom, 1, -1], [right, bottom, -1, -1]].map(([x = 0, y = 0, dx = 0, dy = 0]) => {
      let covered = 0;
      for (let row = 0; row < CORNER; row++) for (let column = 0; column < CORNER; column++) if (!near(pixel(x + dx * (column + 0.5), y + dy * (row + 0.5)), MAP, 30)) covered++;
      return covered;
    });
  });
}

describe('the corners through a turn', () => {
  for (const [layout, at] of SHAPES) {
    for (const step of [1, -1] as const) {
      it(`keeps the pages' corners at rest, as the turn starts and as it ends, ${named(layout, step)}`, async () => {
        const { parts, spread } = await hugging(layout, 560, at);
        mounted = spread;
        const slots = (): Element[] => [...parts.area.querySelectorAll('.asi-book-slot')];
        const rest = await boxCorners(slots());
        spread.dispatch({ type: 'step', step, pageCount: 12 });
        await holdAt(0);
        const first = await boxCorners(slots());
        await holdAt(1);
        const last = await boxCorners(slots());
        const said = JSON.stringify({ rest, first, last });
        // One page is rounded at all four corners; two pages are rounded at the book's four outer corners and square where
        // they meet at the spine, each page's two corners there filled whole.
        const round = rest.filter((covered) => covered < CORNER * CORNER - 6).length;
        const square = rest.filter((covered) => covered === CORNER * CORNER).length;
        expect([round, square], said).toEqual(layout === 'single' ? [4, 0] : [4, 4]);
        expect([first, last].every((moment) => moment.every((covered, index) => Math.abs(covered - (rest[index] ?? 0)) <= 4)), said).toBe(true);
      });
    }
  }

  for (const place of ['floating, at the top', 'floating with a tool on, at the bottom'] as const) {
    it(`keeps a floating panel's rounded corners while it lets the leaf out, ${place}`, async () => {
      const book = await openBook(place, 'spread', 3);
      mounted = book.spread;
      Object.assign(book.frame.style, { top: '80px' });
      await holdAt(0);
      const rest = await boxCorners([book.frame]);
      book.spread.dispatch({ type: 'step', step: 1, pageCount: 12 });
      await holdAt(0.15);
      expect(getComputedStyle(book.frame).overflow).toBe('visible');
      const turning = await boxCorners([book.frame]);
      // What lies in the corners is rounded by its own ground now rather than cut by the panel: they smooth a curve's
      // pixels a little apart (up to 8 along a 15.5 px curve), where a square corner would fill some 50 more.
      const said = JSON.stringify({ rest, turning });
      expect(rest.every((covered) => covered < CORNER * CORNER - 6), said).toBe(true);
      expect(turning.every((covered, index) => Math.abs(covered - (rest[index] ?? 0)) <= 8), said).toBe(true);
    });
  }
});

describe('wheel hit-testing while a leaf turns in Zen mode', () => {
  const cases = [
    ['two pages forward (left page)', 'spread', 3, 1, 'left'],
    ['two pages back (right page)', 'spread', 5, -1, 'right'],
    ['one page back (single page)', 'single', 3, -1, 'single'],
  ] as const;

  for (const [label, layout, at, step, side] of cases) {
    it(`keeps the hidden landing page hit-testable so wheel events never fall through to the map, ${label}`, async () => {
      const book = await openBook('zen, ample room', layout, at);
      mounted = book.spread;
      book.spread.dispatch({ type: 'step', step, pageCount: 12 });
      await holdAt(0.3);
      const turn = book.area.querySelector<HTMLElement>('.asi-page-turn');
      const slot = book.area.querySelector<HTMLElement>(`.asi-book-slot[data-side="${side}"]`);
      const pageEl = slot?.querySelector<HTMLElement>('.asi-book-page') ?? null;
      if (!turn || !slot || !pageEl) throw new Error('missing turning page slot');
      expect(turn.dataset.hides).toBe(side);
      const rect = pageEl.getBoundingClientRect();
      const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
      expect(hit, 'wheel target mid-turn').toBe(pageEl);
      expect(book.area.contains(hit)).toBe(true);
    });
  }
});
