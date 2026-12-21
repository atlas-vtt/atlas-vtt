import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import '../../styles/importer.scss';
import { t } from '../../src/i18n';
import { BAR_REACH_PX, REST_MS } from '../../src/panels/zenBars';
import { reduceMotion } from '../support/searchStage';
import { hiddenParts, middleOf, pointAt, SETTLED_MS, shownParts, wait, zenBook, type ZenBook } from '../support/zenBook';

/**
 * A book in Zen mode under a real pointer: each bar shows on its own while the pointer is over it, the top row with the
 * panel's buttons, the reader's bar and the side panel, and none over the page alone. Resting, only the bar under the
 * pointer stays. A hidden bar takes no press where it lies; without motion the bars come and go at once.
 */

let zen: ZenBook | null = null;

beforeAll(async () => {
  await page.viewport(1500, 1000);
});

afterEach(async () => {
  await reduceMotion(false);
  await zen?.books.dispose();
  zen = null;
});

const RECT = { x: 300, y: 80, width: 1000, height: 700 };

/** Over the right page, away from every bar. */
async function overPage(book: ZenBook): Promise<void> {
  const box = book.frame.getBoundingClientRect();
  await pointAt(box.right - 120, box.bottom - 120);
}

/** Opens the side panel by the reader's bar's switch, the pointer then over the side panel. */
async function openSide(book: ZenBook): Promise<void> {
  await pointAt(...middleOf(book.part('bar')!));
  await wait(SETTLED_MS);
  await userEvent.click(book.frame.querySelector<HTMLElement>(`[aria-label="${t('reader.side.show')}"]`)!);
  await wait(SETTLED_MS);
  await pointAt(...middleOf(book.part('side')!));
  await wait(SETTLED_MS);
}

describe('a book\'s bars in Zen mode', () => {
  it('shows none over the page alone, and each alone over its own place', async () => {
    zen = await zenBook(RECT);
    await openSide(zen);
    await overPage(zen);
    await wait(SETTLED_MS);
    expect(hiddenParts(zen), 'over the page').toEqual(['bar', 'buttons', 'side', 'top']);

    const box = zen.frame.getBoundingClientRect();
    await pointAt(box.left + box.width / 2, box.top + 12);
    await wait(SETTLED_MS);
    expect([shownParts(zen), hiddenParts(zen)], 'over the top row').toEqual([['buttons', 'top'], ['bar', 'side']]);

    await pointAt(...middleOf(zen.part('bar')!));
    await wait(SETTLED_MS);
    expect([shownParts(zen), hiddenParts(zen)], 'over the reader\'s bar').toEqual([['bar'], ['buttons', 'side', 'top']]);

    await pointAt(...middleOf(zen.part('side')!));
    await wait(SETTLED_MS);
    expect([shownParts(zen), hiddenParts(zen)], 'over the side panel').toEqual([['side'], ['bar', 'buttons', 'top']]);
  });

  it('finds the top row from the map just above the panel', async () => {
    zen = await zenBook(RECT);
    await overPage(zen);
    await wait(SETTLED_MS);
    const box = zen.frame.getBoundingClientRect();
    await pointAt(box.left + box.width / 2, box.top - BAR_REACH_PX / 2);
    await wait(SETTLED_MS);
    expect(shownParts(zen)).toEqual(['buttons', 'top']);
  });

  it('hides every bar once the pointer rests on the page or past the panel\'s edge, and keeps the one it rests on', async () => {
    zen = await zenBook(RECT);
    const box = zen.frame.getBoundingClientRect();
    await pointAt(box.left + box.width / 2, box.top - BAR_REACH_PX / 2);
    await wait(SETTLED_MS);
    expect(shownParts(zen), 'moving past the edge').toEqual(['buttons', 'top']);
    const rested = zen;
    await expect.poll(() => hiddenParts(rested), { timeout: REST_MS + 4 * SETTLED_MS, interval: 100 }).toEqual(['bar', 'buttons', 'top']);

    await pointAt(...middleOf(zen.part('bar')!));
    await wait(REST_MS + SETTLED_MS);
    expect(shownParts(zen), 'resting on the reader\'s bar').toEqual(['bar']);
  });

  it('takes no press where a hidden bar lies', async () => {
    zen = await zenBook(RECT);
    await overPage(zen);
    await wait(SETTLED_MS);
    const switches = zen.frame.querySelector<HTMLElement>(`[aria-label="${t('reader.side.show')}"]`)!;
    const under = document.elementFromPoint(...middleOf(switches));
    expect(under !== null && switches.contains(under)).toBe(false);
  });

  it('comes and goes at once without motion', async () => {
    zen = await zenBook(RECT);
    await reduceMotion(true);
    await overPage(zen);
    await wait(50);
    expect(hiddenParts(zen), 'gone at once').toEqual(['bar', 'buttons', 'top']);
    await pointAt(...middleOf(zen.part('bar')!));
    await wait(50);
    expect(shownParts(zen), 'there at once').toEqual(['bar']);
    expect(getComputedStyle(zen.part('bar')!).transitionProperty).toBe('none');
  });
});
