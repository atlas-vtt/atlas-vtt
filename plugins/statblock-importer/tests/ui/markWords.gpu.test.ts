import React from 'react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cdp, page } from 'vitest/browser';
import '../../styles/importer.scss';
import type { Rect } from '../../src/geometry/rect';
import { PageView } from '../../src/ui/scan/book/PageView';
import { BEASTS } from '../bookSchema/printedPage';
import { renderInBook, type BookHarness } from './bookViewHarness';
import { beastBook, wordsAt } from './ownScreenBook';

/**
 * Words of a statblock marked with the mouse on its page, laid out by the importer's stylesheet in Chromium: a drag over
 * them marks them, whichever letter it begins on, and never draws the frame; the question stands inside the page, each
 * answer pressed where it is.
 */

const PAGE = { width: 600, height: 800 };
const LINES = 6;
const book = beastBook(BEASTS.slice(0, 5));

let harness: BookHarness | null = null;
beforeAll(async () => {
  await page.viewport(1000, 1000);
});
afterEach(() => {
  harness?.unmount();
  harness = null;
});

/** The book's one page, a CSS pixel a point, or shown `shown` times as large. */
async function mount(shown = 1): Promise<HTMLElement> {
  const view = React.createElement(PageView, { page: 0, width: PAGE.width * shown, height: PAGE.height * shown, scale: 1, base: 1, onEmptyPress: () => undefined });
  const shell = React.createElement('div', { className: 'asi-importer asi-view', style: { position: 'fixed', left: 0, top: 0, ...PAGE } }, view);
  harness = renderInBook(shell, book.draft, null, {}, 0, {}, { teacher: { correct: async () => undefined }, teaches: true }, book.lines?.(0) ?? []);
  await new Promise((done) => setTimeout(done, 50));
  const sheet = harness.host.querySelector<HTMLElement>('.asi-book-page');
  if (!sheet) throw new Error('no page');
  return sheet;
}

/** A real press of the mouse at `from` on the page, let go at `to`. */
async function drag(sheet: HTMLElement, from: readonly [number, number], to: readonly [number, number] = from): Promise<void> {
  const frame = window.frameElement?.getBoundingClientRect();
  const own = sheet.getBoundingClientRect();
  const browser = cdp() as unknown as { send(method: string, params: Record<string, unknown>): Promise<unknown> };
  // What the mouse does reaches React as it does in Obsidian, outside of any `act`.
  Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', false);
  const mouse = (type: string, [x, y]: readonly [number, number], buttons: number): Promise<unknown> => browser.send('Input.dispatchMouseEvent', { type, x: (frame?.left ?? 0) + own.left + x, y: (frame?.top ?? 0) + own.top + y, button: type === 'mouseMoved' && buttons === 0 ? 'none' : 'left', buttons, clickCount: 1 });
  await mouse('mouseMoved', from, 0);
  await mouse('mousePressed', from, 1);
  if (to !== from) for (const share of [0.3, 0.7, 1]) await mouse('mouseMoved', [from[0] + share * (to[0] - from[0]), from[1] + share * (to[1] - from[1])], 1);
  await mouse('mouseReleased', to, 0);
  await new Promise((done) => requestAnimationFrame(done));
  Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);
}

const frames = (): Rect[] => (harness?.draft().statblocks ?? []).map(({ rect }) => rect);

describe('a drag over the words of a statblock', () => {
  it('marks them though it begins on the first letter beside the frame of the picked one, and leaves every frame as it is', async () => {
    const sheet = await mount();
    const before = frames();
    const [x0, y0, x1, y1] = wordsAt(book, 3, 'Speed 40 ft.');
    await drag(sheet, [150, 57]);
    expect(harness?.viewer().picked).toBe(true);
    await drag(sheet, [x0, (y0 + y1) / 2], [x1, (y0 + y1) / 2]);
    expect(harness?.viewer().mark).toMatchObject({ statblockId: harness?.draft().statblocks[0]?.id, page: 0, rects: [[50, 92, 110, 102]] });
    expect(frames()).toEqual(before);
  });

  it('asks what they are inside the page, over them where the page ends, each answer pressed where it stands', async () => {
    for (const line of [3, 4 * LINES + 5]) {
      const sheet = await mount();
      const [x0, y0, x1, y1] = wordsAt(book, line, line === 3 ? '40 ft.' : 'Damage 1d10+2.');
      await drag(sheet, [x0, (y0 + y1) / 2], [x1, (y0 + y1) / 2]);
      const bar = sheet.querySelector('.asi-mark-choice')?.getBoundingClientRect();
      const edges = sheet.getBoundingClientRect();
      if (!bar) throw new Error('nothing is asked');
      expect([bar.left >= edges.left, bar.right <= edges.right, bar.top >= edges.top, bar.bottom <= edges.bottom], JSON.stringify(bar)).toEqual([true, true, true, true]);
      // It never lies over the words it asks about.
      expect(bar.top >= edges.top + y1 || bar.bottom <= edges.top + y0, JSON.stringify({ bar, y0, y1 })).toBe(true);
      const answers = [...sheet.querySelectorAll('.asi-mark-choice button')];
      expect(answers).toHaveLength(5);
      for (const button of answers) {
        const box = button.getBoundingClientRect();
        expect(document.elementFromPoint((box.left + box.right) / 2, (box.top + box.bottom) / 2)?.closest('button')).toBe(button);
      }
      harness?.unmount();
      harness = null;
    }
  });

  it('asks on two lines where the page is shown too narrow for one, every answer whole on it', async () => {
    const scale = 0.5;
    const sheet = await mount(scale);
    const [x0, y0, x1, y1] = wordsAt(book, 3, '40 ft.').map((at) => at * scale) as [number, number, number, number];
    await drag(sheet, [x0, (y0 + y1) / 2], [x1, (y0 + y1) / 2]);
    const edges = sheet.getBoundingClientRect();
    expect(edges.width).toBeCloseTo(PAGE.width * scale, 0);
    const answers = [...sheet.querySelectorAll('.asi-mark-choice button')].map((button) => button.getBoundingClientRect());
    expect(answers).toHaveLength(5);
    expect(answers.filter((box) => box.left < edges.left || box.right > edges.right)).toEqual([]);
  });

  it('is a click where the mouse stays: it picks the statblock and asks nothing', async () => {
    const sheet = await mount();
    await drag(sheet, [150, 57 + 130]);
    expect([harness?.viewer().shown, harness?.viewer().mark]).toEqual([harness?.draft().statblocks[1]?.id, null]);
  });
});
