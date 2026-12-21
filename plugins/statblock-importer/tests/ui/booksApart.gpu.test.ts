import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { act } from 'react';
import '../../styles/importer.scss';
import { t } from '../../src/i18n';
import { box } from '../support/bookOnlyPanel';
import { layerBooks, type LayerBooks } from '../support/layerBooks';

/**
 * Two books side by side in the real panel layer, one plain and one in Zen mode, under a real pointer: the pointer over
 * either wakes or hides nothing of the other, one page or two chosen in one leaves the other's pages where they are,
 * and each comes back as it was left once closed and opened again.
 */

const PLAIN = { x: 20, y: 60, width: 940, height: 640 };
const ZEN = { x: 980, y: 60, width: 940, height: 640 };

let books: LayerBooks | null = null;

beforeAll(async () => {
  await page.viewport(1940, 1000);
});

afterEach(async () => {
  await books?.dispose();
  books = null;
});

const wait = (ms: number): Promise<void> => act(async () => new Promise((resolve) => setTimeout(resolve, ms)));

/** The top row's opacity, seen through every element around it. */
function headerOpacity(frame: HTMLElement): number {
  let opacity = 1;
  for (let at = frame.querySelector<HTMLElement>('.asi-book-header'); at && at !== document.body; at = at.parentElement) opacity *= Number(getComputedStyle(at).opacity);
  return Math.round(opacity * 100) / 100;
}

const pageBoxes = (frame: HTMLElement): number[][] => [...frame.querySelectorAll('.asi-reader-page')].map((each) => box(each).map(Math.round));

describe('two books side by side', () => {
  it('wake and rest each on its own pointer, and a layout chosen in one leaves the other\'s pages where they are', async () => {
    books = await layerBooks(['Plain', 'Dreamy']);
    const [plain, zen] = books.books;
    if (!plain || !zen) throw new Error('no books');
    act(() => {
      for (const book of [plain, zen]) book.job.reader.edit({ type: 'view', page: 3 });
      zen.job.reader.edit({ type: 'zen', zen: true });
    });
    const left = await plain.open(PLAIN);
    const right = await zen.open(ZEN);

    await userEvent.hover(left.frame.querySelector<HTMLElement>('.asi-reader-page')!);
    await wait(1200);
    const overPlain = [headerOpacity(left.frame), headerOpacity(right.frame)];
    await userEvent.hover(right.frame.querySelector<HTMLElement>('.asi-reader-page')!);
    await wait(1200);
    const overZen = [headerOpacity(left.frame), headerOpacity(right.frame)];
    // In Zen mode a bar wakes over its own place alone.
    const top = right.frame.getBoundingClientRect();
    await userEvent.hover(document.body, { position: { x: Math.round(top.left + top.width / 2), y: Math.round(top.top + 10) } });
    await wait(1200);
    const overZenTop = [headerOpacity(left.frame), headerOpacity(right.frame)];
    expect([overPlain, overZen, overZenTop]).toEqual([[1, 0], [1, 0], [1, 1]]);

    await userEvent.hover(left.frame.querySelector<HTMLElement>('.asi-reader-page')!);
    await wait(1200);
    const zenPages = pageBoxes(right.frame);
    await userEvent.click(left.frame.querySelector<HTMLElement>(`[aria-label="${t('book.layout.single')}"]`)!);
    await wait(900);
    expect([pageBoxes(right.frame).length, pageBoxes(right.frame), left.frame.querySelectorAll('.asi-reader-page').length, plain.job.reader.store.getState().layout, zen.job.reader.store.getState().layout ?? 'spread']).toEqual([2, zenPages, 1, 'single', 'spread']);
  });

  it('come back each as it was left once closed and opened again', async () => {
    books = await layerBooks(['Plain', 'Dreamy']);
    const [plain, zen] = books.books;
    if (!plain || !zen) throw new Error('no books');
    act(() => {
      for (const book of [plain, zen]) book.job.reader.edit({ type: 'view', page: 3 });
      zen.job.reader.edit({ type: 'zen', zen: true });
      plain.job.reader.edit({ type: 'layout', layout: 'single' });
    });
    const first = [await plain.open(PLAIN), await zen.open(ZEN)];
    // Each closed and opened again while the other stays open.
    const again = async (book: typeof plain, opened: (typeof first)[number], rect: typeof PLAIN): Promise<(typeof first)[number]> => {
      act(() => opened.handle.close());
      for (let tries = 0; tries < 60 && opened.frame.isConnected; tries++) await wait(50);
      return book.open(rect);
    };
    const left = await again(plain, first[0]!, PLAIN);
    const right = await again(zen, first[1]!, ZEN);
    const shell = (frame: HTMLElement): Element | null => frame.querySelector('.asi-book-shell');
    expect([
      shell(left.frame)?.hasAttribute('data-book-only'), left.frame.querySelectorAll('.asi-reader-page').length,
      shell(right.frame)?.hasAttribute('data-book-only'), right.frame.querySelectorAll('.asi-reader-page').length,
    ]).toEqual([false, 1, true, 2]);
  });
});
