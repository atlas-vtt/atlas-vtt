import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { act } from 'react';
import '../../styles/importer.scss';
import type { Rect } from '../../src/geometry/rect';
import type { HighlightColor } from '../../src/read/readerTypes';
import { box } from '../support/bookOnlyPanel';
import { screenPixels, type Rgb } from '../support/screenPixels';
import { openToolBook, type Theme, type ToolBook } from '../support/toolBook';
import { atSpeed, opened as openedFromCard, VIEW, wait } from '../support/openWatch';
import { bookPages, PAGE } from './pageTurnScene';
import { holdAt } from './turnViews';

/**
 * A page turned over two pages carries its highlights from the first frame of the turn to the last: the leaf's front and
 * back, the page lying under it and the page it uncovers each show theirs where the page shows them at rest, as dark,
 * never missing and never drawn twice, so neither the turn's start nor its end changes a highlight's pixels.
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
const settle = (ms = 500): Promise<void> => act(async () => new Promise((done) => setTimeout(done, ms)));

/**
 * Each page's highlight, in a colour of its own, where no other page's lies: on the bare paper between the heading and
 * the text columns (`pageTurnScene.ts`), on the left pages clear of the side panel Zen mode lays over them. The book
 * shows its first page alone, so the left pages are the odd ones: open on 1 and 2, a turn forward lifts 2 off 1 and
 * lays 3 over it, uncovering 4.
 */
const MARKED: readonly { readonly page: number; readonly color: HighlightColor; readonly rect: Rect }[] = [
  { page: 1, color: 'yellow', rect: [380, 106, 470, 124] },
  { page: 2, color: 'blue', rect: [100, 106, 250, 124] },
  { page: 3, color: 'green', rect: [490, 106, 590, 124] },
  { page: 4, color: 'pink', rect: [330, 106, 480, 124] },
];

/** A highlight's colour over the paper, told apart by its hue whatever shade the leaf lays over it. */
const IS: Record<HighlightColor, (pixel: Rgb) => boolean> = {
  yellow: ([red, green, blue]) => red - blue > 60 && green - blue > 45,
  blue: ([red, green, blue]) => blue - red > 30 && blue > green,
  green: ([red, green, blue]) => green - blue > 30 && green - red > 25,
  pink: ([red, green, blue]) => red - green > 35 && blue > green,
  purple: ([red, green, blue]) => blue - green > 30 && red - green > 30,
};

const slot = (side: 'left' | 'right' | 'single'): Element => {
  const found = document.querySelector(`.asi-book-slot[data-side="${side}"] > .asi-book-page`);
  if (!found) throw new Error(`no ${side} page`);
  return found;
};

/** The middle of each highlight's place, where its page lies on the screen at rest: the left slot's or the right one's. */
function places(): Record<number, [number, number]> {
  return Object.fromEntries(MARKED.map(({ page: at, rect }) => {
    const [left, top, right, bottom] = box(slot(at % 2 === 1 ? 'left' : 'right'));
    const [x, y] = [(rect[0] + rect[2]) / 2, (rect[1] + rect[3]) / 2];
    return [at, [Math.round(left + (x / PAGE.width) * (right - left)), Math.round(top + (y / PAGE.height) * (bottom - top))]];
  }));
}

/** The pixels at each highlight's place now. */
async function read(at: Record<number, [number, number]>): Promise<Record<number, Rgb>> {
  const pixel = await screenPixels();
  return Object.fromEntries(Object.entries(at).map(([key, [x, y]]) => [key, pixel(x, y)]));
}

/** How many pixels of the leaf's box show `color`. */
async function onLeaf(color: HighlightColor): Promise<number> {
  const parts = [...document.querySelectorAll('.asi-page-turn__strip')].map((part) => part.getBoundingClientRect());
  const [left, top, right, bottom] = [Math.min(...parts.map((each) => each.left)), Math.min(...parts.map((each) => each.top)), Math.max(...parts.map((each) => each.right)), Math.max(...parts.map((each) => each.bottom))];
  const pixel = await screenPixels();
  let count = 0;
  for (let x = Math.ceil(left); x < right; x += 2) for (let y = Math.ceil(top); y < bottom; y += 2) if (IS[color](pixel(x, y))) count++;
  return count;
}

const apart = (a: Rgb, b: Rgb): number => Math.max(...a.map((channel, index) => Math.abs(channel - (b[index] ?? 0))));

describe('a page turned over two pages', () => {
  for (const [theme, bookOnly] of [['dark', false], ['light', false], ['dark', true]] as [Theme, boolean][]) {
    it(`carries every page's highlights from the turn's first frame to its last, ${theme}${bookOnly ? ', in Zen mode' : ''}`, async () => {
      const opened = await openToolBook({ mode: 'floating', width: 1100, height: 760, page: 1, layout: 'spread', theme, bookOnly });
      book = opened;
      act(() => {
        for (const { page: at, color, rect } of MARKED) opened.job.reader.edit({ type: 'highlight', highlight: { id: `h${at}`, page: at, rects: [rect], text: 'Open the gate', color, createdAt: at } });
      });
      await settle();
      const at = places();
      const rest = await read(at);
      expect([IS.yellow(rest[1]!), IS.blue(rest[2]!)], JSON.stringify(rest)).toEqual([true, true]);

      act(() => void opened.keys.step(1, new KeyboardEvent('keydown', { key: 'ArrowRight' })));
      expect(document.querySelector('.asi-page-turn__strip'), 'a leaf turns').not.toBeNull();
      await holdAt(0);
      const first = await read(at);
      await holdAt(0.12);
      const front = await onLeaf('blue');
      await holdAt(0.7);
      const back = await onLeaf('green');
      await holdAt(1);
      const last = await read(at);
      for (const animation of document.getAnimations()) animation.finish();
      await frame();
      await frame();
      const after = await read(at);

      const said = JSON.stringify({ rest, first, last, after, front, back });
      // The first frame: the page under the leaf and the leaf's front show theirs as the pages at rest did.
      expect(Math.max(apart(first[1]!, rest[1]!), apart(first[2]!, rest[2]!)), said).toBeLessThanOrEqual(6);
      // Along the turn: the leaf's front, then its back, shows its page's highlight.
      expect([front > 40, back > 40], said).toEqual([true, true]);
      // The last frame: the leaf's back and the page it uncovered show theirs, as the pages do once it has gone.
      expect([IS.green(last[3]!), IS.pink(last[4]!)], said).toEqual([true, true]);
      expect(Math.max(apart(last[3]!, after[3]!), apart(last[4]!, after[4]!)), said).toBeLessThanOrEqual(6);
    });
  }

  it('carries its highlights on one page: the page lifting off and the page it uncovers', async () => {
    const opened = await openToolBook({ mode: 'floating', width: 1100, height: 760, page: 2, layout: 'single', theme: 'dark' });
    book = opened;
    act(() => {
      opened.job.reader.edit({ type: 'highlight', highlight: { id: 'h2', page: 2, rects: [[100, 106, 250, 124]], text: 'Open the gate', color: 'blue', createdAt: 1 } });
      opened.job.reader.edit({ type: 'highlight', highlight: { id: 'h3', page: 3, rects: [[330, 106, 480, 124]], text: 'Open the gate', color: 'green', createdAt: 2 } });
    });
    await settle();
    const [left, top, right, bottom] = box(slot('single'));
    const onPage = (x: number): [number, number] => [Math.round(left + (x / PAGE.width) * (right - left)), Math.round(top + (115 / PAGE.height) * (bottom - top))];
    const at = { 2: onPage(175), 3: onPage(405) };
    const rest = await read(at);
    act(() => void opened.keys.step(1, new KeyboardEvent('keydown', { key: 'ArrowRight' })));
    await holdAt(0);
    const first = await read(at);
    await holdAt(0.12);
    const lifting = await onLeaf('blue');
    await holdAt(1);
    const last = await read(at);
    for (const animation of document.getAnimations()) animation.finish();
    await frame();
    await frame();
    const after = await read(at);
    const said = JSON.stringify({ rest, first, last, after, lifting });
    expect([IS.blue(rest[2]!), apart(first[2]!, rest[2]!) <= 6, lifting > 40, IS.green(last[3]!), apart(last[3]!, after[3]!) <= 6], said).toEqual([true, true, true, true, true]);
  });

  it('shows on its next turn a highlight as it was changed while no page turned, and none taken away meanwhile', async () => {
    const opened = await openToolBook({ mode: 'floating', width: 1100, height: 760, page: 1, layout: 'spread', theme: 'dark' });
    book = opened;
    const [, blue] = MARKED;
    act(() => opened.job.reader.edit({ type: 'highlight', highlight: { id: 'h2', page: 2, rects: [blue!.rect], text: 'Open the gate', color: 'blue', createdAt: 1 } }));
    await settle();
    act(() => void opened.keys.step(1, new KeyboardEvent('keydown', { key: 'ArrowRight' })));
    for (const animation of document.getAnimations()) animation.finish();
    await settle();
    act(() => void opened.keys.step(-1, new KeyboardEvent('keydown', { key: 'ArrowLeft' })));
    for (const animation of document.getAnimations()) animation.finish();
    await settle();
    act(() => {
      opened.job.reader.edit({ type: 'recolor', id: 'h2', color: 'green' });
      opened.job.reader.edit({ type: 'highlight', highlight: { id: 'h2p', page: 2, rects: [[330, 106, 480, 124]], text: 'Open the gate', color: 'pink', createdAt: 2 } });
    });
    await settle();
    act(() => opened.job.reader.edit({ type: 'unhighlight', id: 'h2p' }));
    await settle();
    act(() => void opened.keys.step(1, new KeyboardEvent('keydown', { key: 'ArrowRight' })));
    await holdAt(0.12);
    const seen = { blue: await onLeaf('blue'), green: await onLeaf('green'), pink: await onLeaf('pink') };
    expect([seen.blue, seen.green > 40, seen.pink], JSON.stringify(seen)).toEqual([0, true, 0]);
  });
});

describe('a book opened from its card onto two pages', () => {
  it('turns its cover open onto a left page that carries its highlights', async () => {
    await page.viewport(VIEW.width, VIEW.height);
    await openedFromCard(await bookPages(12), { layout: 'spread', page: 5, highlights: [{ id: 'h5', page: 5, rects: [[330, 106, 480, 124]], text: 'Open the gate', color: 'green', createdAt: 1 }] });
    for (let tries = 0; tries < 2000 && !document.querySelector('.asi-page-turn__strip'); tries++) await wait(5);
    let most = 0;
    for (let shot = 0; shot < 200 && document.querySelector('.asi-page-turn__strip'); shot++) most = Math.max(most, await onLeaf('green'));
    expect(most, 'pixels of the left page\'s highlight on the cover\'s back').toBeGreaterThan(40);
    await page.viewport(1280, 900);
  });
});
