import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { act } from 'react';
import '../../styles/importer.scss';
import { bookmarkRibbon, ribbonSide } from '../../src/read/bookmarkRibbon';
import type { PageLayout } from '../../src/read/spreads';
import { box } from '../support/bookOnlyPanel';
import { screenPixels, type Rgb } from '../support/screenPixels';
import { openToolBook, type Theme, type ToolBook } from '../support/toolBook';
import { atSpeed, opened as openedFromCard, VIEW, wait } from '../support/openWatch';
import { bookPages, PAGE } from './pageTurnScene';
import { holdAt } from './turnViews';

/**
 * The bookmark ribbon turns with its page: present in pixels on the leaf's front and back faces, the page under it,
 * and the uncovered page from the first frame of a turn to the last, with no pop when the leaf starts or ends, and
 * also on a cover opening onto a bookmarked left page.
 */

let book: ToolBook | null = null;

beforeAll(async () => {
  await page.viewport(1280, 900);
  document.body.style.cssText = 'margin: 0; background: rgb(47 93 58)';
});

afterEach(async () => {
  atSpeed();
  for (const animation of document.getAnimations()) animation.finish();
  await book?.unmount();
  book = null;
});

const frame = (): Promise<void> => new Promise((done) => requestAnimationFrame(() => done()));
const settle = (ms = 450): Promise<void> => act(async () => new Promise((done) => setTimeout(done, ms)));
const apart = (a: Rgb, b: Rgb): number => Math.max(...a.map((channel, index) => Math.abs(channel - (b[index] ?? 0))));
const isCrimson = ([red, green, blue]: Rgb): boolean => red > 80 && red - green > 45 && red - blue > 40 && Math.abs(green - blue) < 25;

const slot = (side: 'left' | 'right' | 'single'): Element => {
  const found = document.querySelector(`.asi-book-slot[data-side="${side}"] > .asi-book-page`);
  if (!found) throw new Error(`no ${side} page`);
  return found;
};

/** Screen coordinate of the ribbon's body centre on `page` in `layout`. */
function ribbonCentre(at: number, layout: PageLayout): [number, number] {
  const side = layout === 'single' ? 'single' : at % 2 === 1 ? 'left' : 'right';
  const [left, top, right, bottom] = box(slot(side));
  const r = bookmarkRibbon(PAGE, ribbonSide(layout, at));
  const [x, y] = [r.x + r.width / 2, r.height * 0.45];
  return [Math.round(left + (x / PAGE.width) * (right - left)), Math.round(top + (y / PAGE.height) * (bottom - top))];
}

async function readAt(points: Record<number, [number, number]>): Promise<Record<number, Rgb>> {
  const pixel = await screenPixels();
  return Object.fromEntries(Object.entries(points).map(([key, [x, y]]) => [key, pixel(x, y)]));
}

/** Counts crimson ribbon pixels currently visible on the turning leaf. */
async function onLeafRibbon(): Promise<number> {
  const parts = [...document.querySelectorAll('.asi-page-turn__strip')].map((part) => part.getBoundingClientRect());
  if (parts.length === 0) return 0;
  const [left, top, right, bottom] = [
    Math.min(...parts.map((each) => each.left)),
    Math.min(...parts.map((each) => each.top)),
    Math.max(...parts.map((each) => each.right)),
    Math.max(...parts.map((each) => each.bottom)),
  ];
  const pixel = await screenPixels();
  let count = 0;
  for (let x = Math.ceil(left); x < right; x += 2) {
    for (let y = Math.ceil(top); y < bottom; y += 2) {
      if (isCrimson(pixel(x, y))) count++;
    }
  }
  return count;
}

describe('bookmark ribbon on turning leaves', () => {
  for (const [theme, bookOnly] of [['dark', false], ['light', false], ['dark', true]] as [Theme, boolean][]) {
    it(`rides on every face of a two-page turn without popping, ${theme}${bookOnly ? ', in Zen mode' : ''}`, async () => {
      const opened = await openToolBook({ mode: 'floating', width: 1100, height: 760, page: 1, layout: 'spread', theme, bookOnly });
      book = opened;
      if (bookOnly) opened.host.setAttribute('data-atlas-panel-idle', '');
      act(() => {
        for (const p of [1, 2, 3, 4]) opened.job.reader.edit({ type: 'toggleBookmark', page: p });
      });
      await settle();

      const points = { 1: ribbonCentre(1, 'spread'), 2: ribbonCentre(2, 'spread'), 3: ribbonCentre(3, 'spread'), 4: ribbonCentre(4, 'spread') };
      const rest = await readAt(points);
      expect([isCrimson(rest[1]!), isCrimson(rest[2]!)], JSON.stringify(rest)).toEqual([true, true]);

      act(() => void opened.keys.step(1, new KeyboardEvent('keydown', { key: 'ArrowRight' })));
      expect(document.querySelector('.asi-page-turn__strip')).not.toBeNull();
      await holdAt(0);
      const first = await readAt(points);
      await holdAt(0.12);
      const front = await onLeafRibbon();
      await holdAt(0.72);
      const back = await onLeafRibbon();
      await holdAt(1);
      const last = await readAt(points);
      for (const animation of document.getAnimations()) animation.finish();
      await frame();
      await frame();
      const after = await readAt(points);

      const said = JSON.stringify({ rest, first, last, after, front, back });
      expect(Math.max(apart(first[1]!, rest[1]!), apart(first[2]!, rest[2]!)), said).toBeLessThanOrEqual(6);
      expect([front > 20, back > 20], said).toEqual([true, true]);
      expect([isCrimson(last[3]!), isCrimson(last[4]!)], said).toEqual([true, true]);
      expect(Math.max(apart(last[3]!, after[3]!), apart(last[4]!, after[4]!)), said).toBeLessThanOrEqual(6);
    });
  }

  it('rides on one-page turns: lifting page and uncovered page match without popping', async () => {
    const opened = await openToolBook({ mode: 'floating', width: 1100, height: 760, page: 2, layout: 'single', theme: 'dark' });
    book = opened;
    act(() => {
      opened.job.reader.edit({ type: 'toggleBookmark', page: 2 });
      opened.job.reader.edit({ type: 'toggleBookmark', page: 3 });
    });
    await settle();

    const points = { 2: ribbonCentre(2, 'single'), 3: ribbonCentre(3, 'single') };
    const rest = await readAt(points);
    act(() => void opened.keys.step(1, new KeyboardEvent('keydown', { key: 'ArrowRight' })));
    await holdAt(0);
    const first = await readAt(points);
    await holdAt(0.15);
    const lifting = await onLeafRibbon();
    await holdAt(1);
    const last = await readAt(points);
    for (const animation of document.getAnimations()) animation.finish();
    await frame();
    await frame();
    const after = await readAt(points);

    const said = JSON.stringify({ rest, first, last, after, lifting });
    expect([isCrimson(rest[2]!), apart(first[2]!, rest[2]!) <= 6, lifting > 20, isCrimson(last[3]!), apart(last[3]!, after[3]!) <= 6], said).toEqual([true, true, true, true, true]);
  });

  it('turns open on the cover\'s back when a book opens onto a bookmarked left page', async () => {
    await page.viewport(VIEW.width, VIEW.height);
    await openedFromCard(await bookPages(12), { layout: 'spread', page: 5, bookmarks: [5] });
    for (let tries = 0; tries < 2000 && !document.querySelector('.asi-page-turn__strip'); tries++) await wait(5);
    let most = 0;
    for (let shot = 0; shot < 200 && document.querySelector('.asi-page-turn__strip'); shot++) most = Math.max(most, await onLeafRibbon());
    expect(most, 'crimson ribbon pixels on the opening cover\'s back').toBeGreaterThan(20);
    await page.viewport(1280, 900);
  });
});
