import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { act } from 'react';
import '../../styles/importer.scss';
import { t } from '../../src/i18n';
import { openToolBook, type ToolBook } from '../support/toolBook';

/**
 * The wheel over a book's pages in the real reader, by the browser's own wheel events: a mouse's notches turn a page
 * each, a trackpad's swipe turns one page however many events it sends, and zoomed in, the wheel pans
 * the page to its end before the next gesture turns.
 */

let book: ToolBook | null = null;

beforeAll(async () => {
  await page.viewport(1280, 800);
  document.body.style.cssText = 'margin: 0; background: rgb(47 93 58)';
});

afterEach(async () => {
  await book?.unmount();
  book = null;
});

const wait = (ms: number): Promise<void> => act(async () => new Promise((done) => setTimeout(done, ms)));

/** A gap longer than one gesture leaves between its events. */
const BETWEEN_GESTURES_MS = 450;

async function opened(): Promise<{ opened: ToolBook; view: HTMLElement; at: () => number }> {
  const one = await openToolBook({ mode: 'floating', width: 1100, height: 700, page: 3, layout: 'single' });
  book = one;
  await wait(400);
  const view = one.host.querySelector<HTMLElement>('.asi-book-spread');
  if (!view) throw new Error('no spread');
  return { opened: one, view, at: () => one.job.reader.store.getState().page };
}

/**
 * A trackpad's swipe: many small events in a row, each a moment after the one before. The browser's driver sends them as
 * one stream only at one size: a call of its own for each takes longer than a gesture leaves between its events. How a
 * swipe's inertia falls away is held in `wheelTurns.test.ts`.
 */
const SWIPE = { delta: { y: 12 }, times: 25 };

describe('the wheel over a book\'s pages', () => {
  it('turns a page for each notch of a mouse\'s wheel, either way', async () => {
    const { view, at } = await opened();
    const seen: number[] = [at()];
    for (const y of [100, 100, 100, -100, -100]) {
      await userEvent.wheel(view, { delta: { y } });
      await wait(BETWEEN_GESTURES_MS);
      seen.push(at());
    }
    expect(seen).toEqual([3, 4, 5, 6, 5, 4]);
  });

  it('turns one page for a trackpad\'s swipe of many events, and one more for the next swipe', async () => {
    const { view, at } = await opened();
    const seen: number[] = [at()];
    for (let swipe = 0; swipe < 2; swipe++) {
      await userEvent.wheel(view, SWIPE);
      await wait(BETWEEN_GESTURES_MS);
      seen.push(at());
    }
    expect(seen).toEqual([3, 4, 5]);
  });

  it('zoomed in, pans the page to its end, and only the gesture after that turns, once', async () => {
    const { opened: one, view, at } = await opened();
    const zoomIn = one.host.querySelector<HTMLElement>(`.asi-reader-bar [aria-label="${t('book.zoomIn')}"]`);
    if (!zoomIn) throw new Error('no zoom');
    await userEvent.click(zoomIn);
    await userEvent.click(zoomIn);
    await wait(500);
    const scroller = view;
    expect(scroller.scrollHeight - scroller.clientHeight).toBeGreaterThan(200);
    const pages: number[] = [];
    const ends: boolean[] = [];
    for (let gesture = 0; gesture < 40 && scroller.scrollTop < scroller.scrollHeight - scroller.clientHeight - 1; gesture++) {
      await userEvent.wheel(view, { delta: { y: 100 } });
      await wait(BETWEEN_GESTURES_MS);
      pages.push(at());
    }
    ends.push(scroller.scrollTop >= scroller.scrollHeight - scroller.clientHeight - 1);
    await userEvent.wheel(view, { delta: { y: 100 }, times: 2 });
    await wait(BETWEEN_GESTURES_MS);
    expect([pages.every((each) => each === 3), ends, at()]).toEqual([true, [true], 4]);
  });
});
