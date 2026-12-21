import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import '../../styles/importer.scss';
import { t } from '../../src/i18n';
import { BAR_REACH_PX, REST_MS } from '../../src/panels/zenBars';
import { reduceMotion } from '../support/searchStage';
import { hiddenParts, middleOf, pointAt, seen, SETTLED_MS, shownParts, wait, zenBook, type ZenBook } from '../support/zenBook';

/**
 * A book in Zen mode under a real pointer: each bar shows on its own while the pointer is over it, the header (the top
 * row with the panel's buttons and the reader's bar, as one) and the side panel, and none over the page alone. Resting,
 * only the bar under the pointer stays. A hidden bar takes no press where it lies; without motion the bars come and go
 * at once.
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

/** The opacity of the top row, the reader's bar and the panel's buttons at every frame while `go` runs and the bars settle. */
async function header(book: ZenBook, go: () => Promise<void>): Promise<number[][]> {
  const frames: number[][] = [];
  let on = true;
  const look = (): void => {
    const parts = seen(book);
    frames.push((['top', 'bar', 'buttons'] as const).map((name) => parts[name]?.[0] ?? -1));
    if (on) requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
  await go();
  await wait(SETTLED_MS);
  on = false;
  return frames;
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
  it('shows none over the page alone, the whole header over either of its rows, and the side panel alone over its place', async () => {
    zen = await zenBook(RECT);
    await openSide(zen);
    await overPage(zen);
    await wait(SETTLED_MS);
    expect(hiddenParts(zen), 'over the page').toEqual(['bar', 'buttons', 'side', 'top']);

    const box = zen.frame.getBoundingClientRect();
    await pointAt(box.left + box.width / 2, box.top + 12);
    await wait(SETTLED_MS);
    expect([shownParts(zen), hiddenParts(zen)], 'over the top row').toEqual([['bar', 'buttons', 'top'], ['side']]);

    await pointAt(...middleOf(zen.part('bar')!));
    await wait(SETTLED_MS);
    expect([shownParts(zen), hiddenParts(zen)], 'over the reader\'s bar').toEqual([['bar', 'buttons', 'top'], ['side']]);

    await pointAt(...middleOf(zen.part('side')!));
    await wait(SETTLED_MS);
    expect([shownParts(zen), hiddenParts(zen)], 'over the side panel').toEqual([['side'], ['bar', 'buttons', 'top']]);
  });

  it('finds the header from the map just above the panel', async () => {
    zen = await zenBook(RECT);
    await overPage(zen);
    await wait(SETTLED_MS);
    const box = zen.frame.getBoundingClientRect();
    await pointAt(box.left + box.width / 2, box.top - BAR_REACH_PX / 2);
    await wait(SETTLED_MS);
    expect(shownParts(zen)).toEqual(['bar', 'buttons', 'top']);
  });

  it('hides every bar once the pointer rests on the page or past the panel\'s edge, and keeps the one it rests on', async () => {
    zen = await zenBook(RECT);
    const box = zen.frame.getBoundingClientRect();
    await pointAt(box.left + box.width / 2, box.top - BAR_REACH_PX / 2);
    await wait(SETTLED_MS);
    expect(shownParts(zen), 'moving past the edge').toEqual(['bar', 'buttons', 'top']);
    const rested = zen;
    await expect.poll(() => hiddenParts(rested), { timeout: REST_MS + 4 * SETTLED_MS, interval: 100 }).toEqual(['bar', 'buttons', 'top']);

    await pointAt(...middleOf(zen.part('bar')!));
    await wait(REST_MS + SETTLED_MS);
    expect(shownParts(zen), 'resting on the reader\'s bar').toEqual(['bar', 'buttons', 'top']);
  });

  it('takes no press where a hidden bar lies', async () => {
    zen = await zenBook(RECT);
    await overPage(zen);
    await wait(SETTLED_MS);
    const switches = zen.frame.querySelector<HTMLElement>(`[aria-label="${t('reader.side.show')}"]`)!;
    const under = document.elementFromPoint(...middleOf(switches));
    expect(under !== null && switches.contains(under)).toBe(false);
  });

  it('fades the header\'s rows and the panel\'s buttons in and out as one, at every frame', async () => {
    zen = await zenBook(RECT);
    await overPage(zen);
    await wait(SETTLED_MS);
    const shown = await header(zen, () => pointAt(...middleOf(zen!.part('bar')!)));
    const hidden = await header(zen, () => overPage(zen!));
    for (const [way, frames] of [['in', shown], ['out', hidden]] as const) {
      expect(frames.filter((opacities) => Math.max(...opacities) - Math.min(...opacities) > 0.02), `apart fading ${way}`).toEqual([]);
      expect(frames.some(([top = 0]) => top > 0 && top < 1), `a frame fading ${way}`).toBe(true);
    }
  });

  it('keeps the whole header while a press that began on the reader\'s bar lasts', async () => {
    zen = await zenBook(RECT);
    const bar = zen.part('bar')!;
    const [, y] = middleOf(bar);
    await pointAt(...middleOf(bar));
    await wait(SETTLED_MS);
    const box = bar.getBoundingClientRect();
    const bare = Array.from({ length: Math.floor(box.width / 4) }, (_, step) => box.left + 4 + step * 4).find((x) => {
      const under = document.elementFromPoint(x, y);
      const control = under?.closest('button, input, a, [role]');
      return under !== null && bar.contains(under) && !(control && bar.contains(control));
    });
    if (bare === undefined) throw new Error('no bare place on the reader\'s bar');
    await userEvent.pointer({ coords: { x: bare, y } });
    await wait(SETTLED_MS);
    await userEvent.pointer({ keys: '[MouseLeft>]' });
    const panel = zen.frame.getBoundingClientRect();
    await userEvent.pointer({ coords: { x: panel.right - 120, y: panel.bottom - 120 } });
    await wait(SETTLED_MS);
    expect(shownParts(zen), 'pressed').toEqual(['bar', 'buttons', 'top']);
    await userEvent.pointer({ keys: '[/MouseLeft]' });
    await wait(SETTLED_MS);
    expect(hiddenParts(zen), 'let go over the page').toEqual(['bar', 'buttons', 'top']);
  });

  it('comes and goes at once without motion', async () => {
    zen = await zenBook(RECT);
    await reduceMotion(true);
    await overPage(zen);
    await wait(50);
    expect(hiddenParts(zen), 'gone at once').toEqual(['bar', 'buttons', 'top']);
    await pointAt(...middleOf(zen.part('bar')!));
    await wait(50);
    expect(shownParts(zen), 'there at once').toEqual(['bar', 'buttons', 'top']);
    expect(getComputedStyle(zen.part('bar')!).transitionProperty).toBe('none');
  });
});
