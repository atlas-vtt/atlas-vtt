import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import '../../styles/importer.scss';
import type { PageLayout } from '../../src/read/spreads';
import { THEME } from '../support/bookOnlyPanel';
import { MAP } from '../support/hugPanel';
import { screenPixels } from '../support/screenPixels';
import type { MountedSpread } from './pageTurnScene';
import { frame, holdAt, openBook, VIEW, type TurnPlace } from './turnViews';

/**
 * The spine of two pages lying open, read off the screen: each page darkens toward it alike, as a bound book's paper
 * curves into its binding, no page's shadow falls across it onto the other, and a page turned over it changes that
 * darkening by small steps only, either way, ending as the spread at rest; only in the frames its leaf passes edge on
 * over the spine does the leaf's edge stand there instead, and either side of them the leaf shades both pages by it.
 * One page has no spine.
 */

/** Obsidian's own shadows in its dark theme, which the pages' drop shadows are drawn from. */
const SHADOWS = '--shadow-s: 0px 1px 2px rgba(0, 0, 0, .121), 0px 3.4px 6.7px rgba(0, 0, 0, .179), 0px 15px 30px rgba(0, 0, 0, .3); --shadow-l: 0px 1.8px 7.3px rgba(0, 0, 0, .071), 0px 6.3px 24.7px rgba(0, 0, 0, .112), 0px 30px 90px rgba(0, 0, 0, .2);';
/** The share of a page's width its gutter darkens (`_spine.scss`). */
const GUTTER = 0.04;
const PLACES: TurnPlace[] = ['zen, ample room', 'floating, at the top'];
/** Within 20 degrees of upright the leaf's first strip is seen edge on. */
const EDGE_ON = Math.sin((20 * Math.PI) / 180);

/** The cosine of the angle the leaf's first strip, at the hinge, stands at: 1 lying flat, 0 upright. */
function hingeCos(): number {
  const strip = document.querySelector('.asi-page-turn__strip');
  return strip ? new DOMMatrixReadOnly(getComputedStyle(strip).transform).m11 : 1;
}

let mounted: MountedSpread | null = null;

beforeAll(async () => {
  await page.viewport(VIEW.width, VIEW.height);
});

afterEach(() => {
  mounted?.unmount();
  mounted = null;
  document.body.replaceChildren();
});

async function open(place: TurnPlace, layout: PageLayout): Promise<void> {
  document.body.style.cssText = `${THEME} ${SHADOWS} --mono-100: #fff; margin: 0; background: rgb(${MAP.join(' ')})`;
  const book = await openBook(place, layout, 3);
  mounted = book.spread;
  await frame();
  await frame();
}

const pageIn = (side: string): DOMRect => {
  const found = document.querySelector(`.asi-book-slot[data-side="${side}"] > .asi-book-page`);
  if (!found) throw new Error(`no page on the ${side}`);
  return found.getBoundingClientRect();
};

/** Rows of the pages' margins by the spine, where the stage's pages are bare paper. */
const rowsOf = (box: DOMRect): number[] => [0.3, 0.4, 0.5, 0.6, 0.7].map((share) => Math.round(box.top + box.height * share));

/**
 * How much darker than its own paper each column of a page is, from the spine outward, `columns` of them: one minus
 * the brightness there over the brightness of the paper well inside the margin, the lightest of the rows read.
 */
async function profiles(columns: number): Promise<{ left: number[]; right: number[] }> {
  const pixel = await screenPixels();
  const left = pageIn('left');
  const right = pageIn('right');
  const rows = rowsOf(left);
  const light = (x: number): number => Math.max(...rows.map((y) => pixel(x, y).reduce((sum, channel) => sum + channel, 0)));
  const paperLeft = light(Math.round(left.right - left.width * 0.09));
  const paperRight = light(Math.round(right.left + right.width * 0.09));
  return {
    left: Array.from({ length: columns }, (_, at) => 1 - light(Math.floor(left.right) - 1 - at) / paperLeft),
    right: Array.from({ length: columns }, (_, at) => 1 - light(Math.ceil(right.left) + at) / paperRight),
  };
}

const round = (values: number[]): string => values.map((value) => value.toFixed(3)).join(' ');

describe('the spine of two pages at rest', () => {
  for (const place of PLACES) {
    it(`darkens both pages toward it alike, and no page's shadow falls across it, ${place}`, async () => {
      await open(place, 'spread');
      const width = pageIn('left').width;
      const gutter = Math.floor(width * GUTTER);
      const { left, right } = await profiles(Math.floor(width * 0.08));
      const said = `left ${round(left)}\nright ${round(right)}`;
      for (let at = 1; at < gutter; at++) expect(Math.abs((left[at] ?? 0) - (right[at] ?? 0)), `column ${at}: ${said}`).toBeLessThan(0.03);
      expect(left[1], `a gutter by the spine: ${said}`).toBeGreaterThan(0.08);
      expect(Math.max(left[1] ?? 0, right[1] ?? 0), `a gutter, not a shadow: ${said}`).toBeLessThan(0.2);
      // Past the gutter's own width the paper is its own colour on both sides: nothing of the other page falls there.
      const past = [...left.slice(gutter + 1), ...right.slice(gutter + 1)];
      expect(Math.max(...past), `past the gutter: ${said}`).toBeLessThan(0.012);
    });
  }
});

describe('a page turned over the spine', () => {
  for (const step of [1, -1] as const) {
    it(`changes the darkening by the spine by small steps on each side, and ends as the spread at rest, ${step === 1 ? 'forward' : 'back'}`, async () => {
      await open('zen, ample room', 'spread');
      const width = pageIn('left').width;
      const near = Math.max(2, Math.floor(width * GUTTER * 0.5));
      const at = async (): Promise<[number, number]> => {
        const { left, right } = await profiles(near);
        const mean = (values: number[]): number => values.slice(1).reduce((sum, value) => sum + value, 0) / (values.length - 1);
        return [mean(left), mean(right)];
      };
      const seen: [number, number][] = [await at()];
      // The frames the leaf passes edge on over the spine: what lies by it there is the leaf's edge, seen in perspective.
      const edgeOn = new Set<number>();
      mounted?.dispatch({ type: 'step', step, pageCount: 12 });
      for (let share = 0; share <= 32; share++) {
        await holdAt(share / 32);
        if (Math.abs(hingeCos()) < EDGE_ON) edgeOn.add(seen.length);
        seen.push(await at());
      }
      for (const animation of document.getAnimations()) animation.finish();
      await frame();
      await frame();
      const after = await at();
      seen.push(after);
      await new Promise((done) => setTimeout(done, 400));
      const rest = await at();
      const said = seen.map(([left, right]) => `${left.toFixed(3)}/${right.toFixed(3)}`).join(' ');
      const jumps = seen.slice(1).map(([left, right], index) => (edgeOn.has(index) || edgeOn.has(index + 1) ? 0 : Math.max(Math.abs(left - (seen[index]?.[0] ?? 0)), Math.abs(right - (seen[index]?.[1] ?? 0)))));
      expect(edgeOn.size, `frames edge on: ${[...edgeOn].join(' ')}`).toBeLessThanOrEqual(4);
      expect(Math.max(...jumps), `steps of the darkening by the spine, frame to frame: ${said}`).toBeLessThan(0.05);
      expect([Math.min(...seen.flat()) > -0.06, Math.max(...seen.flat()) < 0.3], `the darkening by the spine: ${said}`).toEqual([true, true]);
      // Either side of its edge-on frames the leaf stands over the spine and shades both pages by it: the page it left
      // keeps that shade as it passes, rather than lying lit at once.
      const beside = [Math.min(...edgeOn) - 1, Math.max(...edgeOn) + 1].map((index) => seen[index] ?? rest);
      expect(beside.flat().map((value) => value - Math.max(...rest) > 0.05), `the frames beside the edge-on ones: ${said}`).toEqual([true, true, true, true]);
      expect(after.map((value) => value.toFixed(3)), 'the frame after the turn, and the spread at rest').toEqual(rest.map((value) => value.toFixed(3)));
      expect(Math.abs(rest[0] - rest[1]), `at rest after the turn: ${said}`).toBeLessThan(0.03);
    });
  }
});

describe('one page', () => {
  it('has no spine: its edges are its paper', async () => {
    await open('zen, ample room', 'single');
    const shown = document.querySelector('.asi-book-slot[data-side="single"] > .asi-book-page')?.getBoundingClientRect();
    if (!shown) throw new Error('no page');
    const pixel = await screenPixels();
    const rows = rowsOf(shown);
    const light = (x: number): number => Math.max(...rows.map((y) => pixel(x, y).reduce((sum, channel) => sum + channel, 0)));
    const paper = light(Math.round(shown.left + shown.width * 0.08));
    const edges = Array.from({ length: Math.floor(shown.width * 0.06) }, (_, at) => [1 - light(Math.ceil(shown.left) + 1 + at) / paper, 1 - light(Math.floor(shown.right) - 2 - at) / paper]).flat();
    expect(Math.max(...edges), round(edges)).toBeLessThan(0.012);
  });
});
