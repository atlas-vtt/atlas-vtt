import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import '../../styles/importer.scss';
import { box, THEME, type Box } from '../support/bookOnlyPanel';
import { hugging as hug, MAP, pagesBox } from '../support/hugPanel';
import { near, screenPixels } from '../support/screenPixels';
import type { MountedSpread } from './pageTurnScene';

/**
 * A book in book only, laid out by the importer's stylesheet with the real spread, in a panel of the pages' shape as
 * the layer gives it: at the size that fits the pages are the panel's box to the pixel, and nothing of the panel shows
 * on the map behind it, beside the pages, in their corners or in a slot without a page, where a press reaches the map.
 */

const HEIGHTS = { single: [640, 800, 960], spread: [400, 600, 800] } as const;

let mounted: MountedSpread | null = null;

beforeAll(async () => {
  await page.viewport(1500, 1000);
  document.body.style.cssText = `${THEME} margin: 0; background: rgb(${MAP.join(' ')})`;
});

afterEach(() => {
  mounted?.unmount();
  mounted = null;
  document.body.replaceChildren();
});

async function hugging(...args: Parameters<typeof hug>): Promise<Awaited<ReturnType<typeof hug>>['parts']> {
  const made = await hug(...args);
  mounted = made.spread;
  return made.parts;
}

const gaps = (outer: Box, inner: Box): number[] => [inner[0] - outer[0], inner[1] - outer[1], outer[2] - inner[2], outer[3] - inner[3]];

/** Points just outside the panel's box, at the middle of each side, and inside its corners, outside the pages' rounding. */
function besideAndCorners([left, top, right, bottom]: Box): [number, number][] {
  const [x, y] = [(left + right) / 2, (top + bottom) / 2];
  return [[x, top - 2], [x, bottom + 1], [left - 2, y], [right + 1, y], [left + 1, top + 1], [right - 2, top + 1], [left + 1, bottom - 2], [right - 2, bottom - 2]];
}

describe('book only at the size that fits', () => {
  for (const layout of ['single', 'spread'] as const) {
    for (const height of HEIGHTS[layout]) {
      it(`covers the panel's box with ${layout === 'single' ? 'one page' : 'two pages'} edge to edge at a height of ${height}`, async () => {
        const parts = await hugging(layout, height, 2);
        const frame = box(parts.frame);
        const covered = pagesBox(parts);
        expect(gaps(frame, covered).every((gap) => Math.abs(gap) <= 1), JSON.stringify({ frame, covered })).toBe(true);
      });
    }
  }

  it('draws nothing of the panel beside the pages or in their corners, at rest and with the pointer over it', async () => {
    for (const idle of [true, false]) {
      const parts = await hugging('spread', 600, 2, idle);
      const style = getComputedStyle(parts.frame);
      expect([style.backgroundColor, style.borderTopWidth, style.boxShadow]).toEqual(['rgba(0, 0, 0, 0)', '0px', 'none']);
      const pixel = await screenPixels();
      const samples = besideAndCorners(box(parts.frame)).map(([x, y]) => ({ x, y, rgb: pixel(x, y) }));
      expect(samples.filter((sample) => !near(sample.rgb, MAP)), JSON.stringify(samples)).toEqual([]);
      mounted?.unmount();
      mounted = null;
      document.body.replaceChildren();
    }
  });

  it('lets the pages cast their own shadow on the map around the panel', async () => {
    document.body.style.setProperty('--shadow-l', '0 10px 30px rgb(0 0 0 / 60%)');
    const parts = await hugging('single', 640, 2);
    const [left, , right, bottom] = box(parts.frame);
    const pixel = await screenPixels();
    const below = pixel((left + right) / 2, bottom + 12);
    document.body.style.removeProperty('--shadow-l');
    expect(near(below, MAP, 6), JSON.stringify(below)).toBe(false);
  });

  for (const [at, empty] of [[0, 'left'], [11, 'right']] as const) {
    it(`shows the map in the ${empty} slot where no page lies at rest and lets a press there through to it, and shows the panel's ground there while the bars show`, async () => {
      for (const idle of [true, false]) {
        const parts = await hugging('spread', 600, at, idle);
        const slot = parts.area.querySelector(`.asi-book-slot[data-side='${empty}']`)?.getBoundingClientRect();
        if (!slot) throw new Error('no slot');
        // Below the bars, which lie over the top of the pages with their own surface while the pointer is over the panel.
        const points: [number, number][] = [[slot.left + slot.width / 2, slot.top + slot.height * 0.6], [slot.left + slot.width / 2, slot.bottom - 20]];
        const pixel = await screenPixels();
        expect(points.map(([x, y]) => near(pixel(x, y), MAP)), `idle ${idle}`).toEqual([idle, idle]);
        expect(points.map(([x, y]) => parts.frame.contains(document.elementFromPoint(x, y))), `idle ${idle}`).toEqual([!idle, !idle]);
        mounted?.unmount();
        mounted = null;
        document.body.replaceChildren();
      }
    });
  }

  it('keeps its box as the pages zoom in, cutting them with the pages\' corners, and covers it again at the size that fits', async () => {
    const parts = await hugging('single', 800, 2);
    const frame = box(parts.frame);
    mounted?.dispatch({ type: 'zoom', zoom: 2 });
    await expect.poll(() => parts.area.querySelector('.asi-book-spread')?.hasAttribute('data-pannable')).toBe(true);
    await expect.poll(() => box(parts.area.querySelector('.asi-book-page')!)[3] - box(parts.area.querySelector('.asi-book-page')!)[1], { timeout: 2000 }).toBeGreaterThan(1500);
    const spread = parts.area.querySelector<HTMLElement>('.asi-book-spread')!;
    expect([box(spread), getComputedStyle(spread).overflow, getComputedStyle(spread).borderRadius]).toEqual([frame, 'hidden', '15.5px']);
    const pixel = await screenPixels();
    expect(besideAndCorners(frame).map(([x, y]) => pixel(x, y)).filter((rgb) => !near(rgb, MAP))).toEqual([]);
    mounted?.dispatch({ type: 'zoom', zoom: 1 });
    await expect.poll(() => gaps(frame, pagesBox(parts)).every((gap) => Math.abs(gap) <= 1), { timeout: 2000 }).toBe(true);
  });
});
