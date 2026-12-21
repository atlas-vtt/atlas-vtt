import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { act } from 'react';
import '../../styles/importer.scss';
import { t } from '../../src/i18n';
import { NARROW_PX } from '../../src/ui/panel/usePanelLayout';
import { box } from '../support/bookOnlyPanel';
import { layerBooks, type LayerBooks } from '../support/layerBooks';
import { screenPixels, type Rgb } from '../support/screenPixels';

/**
 * "Two-page layout" in a floating panel of the real layer too narrow for them: the panel widens around its middle to
 * hold them, and both pages are drawn whole in it, the page shown before one of them (pictures before and after).
 */

let books: LayerBooks | null = null;

beforeAll(async () => {
  await page.viewport(1500, 1000);
});

afterEach(async () => {
  await books?.dispose();
  books = null;
});

const wait = (ms: number): Promise<void> => act(async () => new Promise((resolve) => setTimeout(resolve, ms)));

/** Spots over a page's box, a margin in from its edges, that show the page's paper or its print: never the ground. */
async function blank(frame: HTMLElement): Promise<number> {
  const pixel = await screenPixels();
  const ground = getComputedStyle(frame.querySelector('.asi-reader__spread')!).backgroundColor.match(/\d+/g)?.map(Number) ?? [0, 0, 0];
  let missing = 0;
  for (const sheet of frame.querySelectorAll('.asi-reader-page')) {
    const [left, top, right, bottom] = box(sheet);
    for (let y = top + 8; y < bottom - 8; y += 12) {
      for (let x = left + 8; x < right - 8; x += 12) {
        const colour: Rgb = pixel(Math.round(x), Math.round(y));
        if (colour.every((value, at) => Math.abs(value - (ground[at] ?? 0)) <= 3)) missing++;
      }
    }
  }
  return missing;
}

describe('two pages chosen in a floating panel too narrow for them', () => {
  it('widen it around its middle, and both are drawn whole, the page shown before one of them', async () => {
    books = await layerBooks(['Book']);
    const [book] = books.books;
    if (!book) throw new Error('no book');
    act(() => book.job.reader.edit({ type: 'view', page: 3 }));
    const { frame } = await book.open({ x: 300, y: 80, width: 700, height: 640 });
    await wait(600);
    const before = box(frame);
    const shown = [...frame.querySelectorAll('.asi-reader-page')].map((each) => each.getAttribute('data-reader-page'));
    await page.screenshot({ path: '__screenshots__/two-pages-before.png' });
    await userEvent.click(frame.querySelector<HTMLElement>(`[aria-label="${t('book.layout.spread')}"]`)!);
    await wait(1200);
    await page.screenshot({ path: '__screenshots__/two-pages-after.png' });
    const after = box(frame);
    const pages = [...frame.querySelectorAll('.asi-reader-page')].map((each) => each.getAttribute('data-reader-page'));
    expect([
      shown, after[2] - after[0] >= NARROW_PX, Math.abs((after[0] + after[2]) / 2 - (before[0] + before[2]) / 2) <= 1,
      pages.length, pages.includes(shown[0] ?? null), frame.querySelectorAll('.asi-reader-page canvas[data-drawn]').length, await blank(frame),
    ]).toEqual([['3'], true, true, 2, true, 2, 0]);
  });
});
