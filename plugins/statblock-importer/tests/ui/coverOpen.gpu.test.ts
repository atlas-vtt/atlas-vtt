import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import '../../styles/importer.scss';
import type { Rect } from '../../src/panels/panelGeometry';
import type { PageBitmap } from '../../src/worker/protocol';
import { stage } from '../support/flightStage';
import { atSpeed, covered, opened, paperBeside, RATE, RECT, rectOf, settled, untilSettled, VIEW, wait } from '../support/openWatch';
import { near, screenPixels, type Rgb } from '../support/screenPixels';
import { bookPages } from './pageTurnScene';

/**
 * A book opened on two pages comes in as a closed book: its cover lands on the right page with nothing of the book on
 * the left, then turns open over the spine onto the left page, and the spread is then as a book opened without a
 * flight shows it. Where its pages are not drawn yet, they are paper, in a dark theme too. Played slowed down, so
 * each frame on screen can be read; on one page no cover turns.
 */

let pages: PageBitmap[] = [];

beforeAll(async () => {
  await page.viewport(VIEW.width, VIEW.height);
  pages = await bookPages(12);
});

afterEach(() => {
  atSpeed();
  document.body.replaceChildren();
});

const slot = (side: 'left' | 'right'): Rect | null => rectOf(document.querySelector(`.asi-book-slot[data-side="${side}"]`));
const leafLeft = (): number => Math.min(...[...document.querySelectorAll('.asi-page-turn__strip, .asi-page-turn__face')].map((part) => part.getBoundingClientRect().left));

/**
 * Reads the screen until the open is over: the pixels of paper drawn in the left page's place where neither the cover
 * nor the leaf is, in every frame from the one its page is laid out in until the leaf comes over the spine; and
 * whether a leaf turned.
 */
async function watchLeft(): Promise<{ paper: number[]; turned: boolean }> {
  const paper: number[] = [];
  let turned = false;
  for (let shot = 0; shot < 400 && !(turned && settled()); shot++) {
    const left = slot('left');
    turned ||= document.querySelector('.asi-page-turn__leaf') !== null;
    const over = covered();
    // Once the leaf turning open comes over the spine, the left page is its to show.
    if (turned && left && over && over.x < left.x + left.width - 8) break;
    if (!left) {
      await wait(10);
      continue;
    }
    paper.push(await paperBeside(left));
  }
  return { paper, turned };
}

/** The middle grey, 0 to 1, of `area` on screen. */
async function grey(area: Rect): Promise<number> {
  const pixel = await screenPixels();
  const greys: number[] = [];
  for (let x = Math.ceil(area.x) + 4; x < area.x + area.width - 4; x += 5) for (let y = Math.ceil(area.y) + 4; y < area.y + area.height - 4; y += 5) greys.push(pixel(x, y).reduce((sum, channel) => sum + channel, 0) / 765);
  return greys.sort((a, b) => a - b)[Math.floor(greys.length / 2)] ?? 0;
}

/** The mean grey, 0 to 1, of `area` on screen. */
async function mean(area: Rect): Promise<number> {
  const pixel = await screenPixels();
  let [sum, count] = [0, 0];
  for (let x = Math.ceil(area.x) + 4; x < area.x + area.width - 4; x += 4) {
    for (let y = Math.ceil(area.y) + 4; y < area.y + area.height - 4; y += 4) {
      sum += pixel(x, y).reduce((total, channel) => total + channel, 0) / 765;
      count++;
    }
  }
  return count > 0 ? sum / count : 0;
}

/** The pixels of the panel's box on screen. */
async function panelPixels(): Promise<Rgb[]> {
  const pixel = await screenPixels();
  const colours: Rgb[] = [];
  for (let x = RECT.x + 4; x < RECT.x + RECT.width - 4; x += 4) for (let y = RECT.y + 4; y < RECT.y + RECT.height - 4; y += 4) colours.push(pixel(x, y));
  return colours;
}

describe('a book opened on two pages', () => {
  for (const [name, book] of [['in a floating panel', { layout: 'spread', page: 5 }], ['in Zen mode', { layout: 'spread', page: 5, bookOnly: true }], ['before its pages are drawn', { layout: 'spread', page: 5, readyAfter: 6000 }]] as const) {
    it(`comes in closed, nothing of a page on its left until its cover turns open onto it, ${name}`, async () => {
      await opened(pages, book);
      const { paper, turned } = await watchLeft();
      expect(turned, 'its cover turns open').toBe(true);
      expect(paper.length, 'frames read').toBeGreaterThan(5);
      expect(paper.filter((count) => count > 0), JSON.stringify(paper)).toEqual([]);
    });
  }

  it('shows paper where its pages are not drawn yet, in a dark theme: the cover\'s back, then both pages until they are', async () => {
    // A large book's first pages render 800 ms after it opens.
    await opened(pages, { layout: 'spread', page: 5, readyAfter: 800 / RATE });
    const seen: string[] = [];
    for (let shot = 0; shot < 3000 && !document.querySelector('.asi-book-slot[data-side="left"] canvas[data-drawn]'); shot++) {
      const [left, right] = [slot('left'), slot('right')];
      const turning = document.querySelector('.asi-page-turn__leaf') !== null;
      const handed = turning || seen.length > 0;
      if (!left || !right || !handed) {
        await wait(10);
        continue;
      }
      // The leaf over the spine shows its back; lain down, the left page; once the cover lies on it, the right page.
      if (turning && leafLeft() < left.x + left.width - 40) seen.push(`back ${(await grey({ ...left, x: leafLeft(), width: left.x + left.width - leafLeft() })).toFixed(2)}`);
      if (!turning) seen.push(`left ${(await grey(left)).toFixed(2)}`);
      if (!document.querySelector('.asi-page-turn[data-settling]')) seen.push(`right ${(await grey(right)).toFixed(2)}`);
      await wait(10);
    }
    const dark = seen.filter((each) => Number(each.split(' ')[1]) < 0.6);
    expect(seen.length, JSON.stringify(seen)).toBeGreaterThan(5);
    expect(dark, JSON.stringify(seen)).toEqual([]);
  });

  it('brings in a page drawn while the cover turns over its paper\'s fade once the cover lies down, never in one frame', async () => {
    // The left page renders while the cover turns, as a large book's first page did after a restart.
    await opened(pages, { layout: 'spread', page: 5, readyAfter: 450 / RATE });
    for (let tries = 0; tries < 2000 && !document.querySelector('.asi-page-turn__leaf'); tries++) await wait(5);
    for (let tries = 0; tries < 4000 && document.querySelector('.asi-page-turn__leaf'); tries++) await wait(5);
    const means: number[] = [];
    for (let shot = 0; shot < 60; shot++) {
      const left = slot('left');
      if (left) means.push(await mean(left));
      if (means.length > 4 && means.slice(-4).every((value) => Math.abs(value - (means.at(-1) ?? 0)) < 0.002)) break;
    }
    const [paper, page] = [Math.max(...means), means.at(-1) ?? 0];
    const between = means.filter((value) => value < paper - 0.15 * (paper - page) && value > page + 0.15 * (paper - page));
    expect(paper - page, JSON.stringify(means)).toBeGreaterThan(0.03);
    expect(between.length, JSON.stringify(means)).toBeGreaterThanOrEqual(2);
  });

  it('ends on the spread a book opened without a flight shows', async () => {
    await opened(pages, { layout: 'spread', page: 5 }, false);
    await untilSettled();
    const flown = await panelPixels();
    document.body.replaceChildren();
    const at = stage(RECT, false);
    at.layer.open(at.readerBook('light', at.covers.light, { layout: 'spread', page: 5, bitmaps: pages }));
    await untilSettled();
    const plain = await panelPixels();
    const apart = flown.filter((colour, index) => !near(colour, plain[index] ?? colour, 12)).length;
    expect(apart, `of ${flown.length} pixels`).toBeLessThanOrEqual(flown.length * 0.002);
  });

  for (const leave of ['close', 'stash', 'open again'] as const) {
    it(`leaves no leaf and no hidden page when it is ${{ close: 'closed', stash: 'minimised', 'open again': 'opened again' }[leave]} as it opens`, async () => {
      const at = await opened(pages, { layout: 'spread', page: 5 });
      for (let tries = 0; tries < 400 && !document.querySelector('.asi-page-turn__leaf'); tries++) await wait(5);
      const handle = at.layer.open(at.readerBook('light', at.covers.light, { layout: 'spread', page: 5, bitmaps: pages }));
      if (leave === 'close') handle.close();
      else if (leave === 'stash') handle.stash();
      atSpeed();
      await wait(1500);
      expect(document.querySelectorAll('.asi-page-turn__leaf, .asi-flight')).toHaveLength(0);
      expect(document.querySelector('[data-cover-shut], .asi-page-turn[data-hides], .asi-page-turn[data-settling]')).toBeNull();
    });
  }
});

describe('a book opened otherwise', () => {
  for (const [name, book] of [['on one page', { layout: 'single', page: 5 }], ['on its first spread, its first page alone on the right', { layout: 'spread', page: 0 }]] as const) {
    it(`turns no cover, ${name}`, async () => {
      await opened(pages, book);
      let turned = false;
      for (let tries = 0; tries < 300 && (tries < 20 || !settled()); tries++) {
        turned ||= document.querySelector('.asi-page-turn__leaf') !== null;
        await wait(20);
      }
      expect(turned).toBe(false);
      expect(document.querySelector('[data-cover-shut]')).toBeNull();
    });
  }
});
