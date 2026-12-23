import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { t } from '../../src/i18n';
import '../../styles/importer.scss';
import { screenPixels, type Rgb } from '../support/screenPixels';
import { floatingBook, middleOf, pointAt, SETTLED_MS, wait, zenBook, type ZenBook } from '../support/zenBook';

/**
 * A book's floating panel casts its shadow on the map in every state: floating with its bars, and in Zen mode at rest,
 * with a bar or the side panel shown, and while a bar fades out. Each spot just past the panel's edge is darker than
 * the map there without the panel.
 */

let book: Omit<ZenBook, 'host'> | null = null;

beforeAll(async () => {
  await page.viewport(1500, 1000);
});

afterEach(async () => {
  await book?.books.dispose();
  book = null;
});

const RECT = { x: 300, y: 80, width: 1000, height: 700 };
/** How much darker than the bare map a spot in the shadow is, at the least, in levels of its brightest channel. */
const DARKER = 3;

const light = (colour: Rgb): number => Math.max(...colour);

/** The map as it is with the panel hidden: what the shadow falls on. */
async function bareMap(frame: HTMLElement): Promise<(x: number, y: number) => Rgb> {
  frame.style.visibility = 'hidden';
  await wait(100);
  const bare = await screenPixels();
  frame.style.visibility = '';
  await wait(100);
  return bare;
}

/** How much darker than `bare` each spot past the panel's right edge and under its bottom edge is now. */
async function shade(frame: HTMLElement, bare: (x: number, y: number) => Rgb): Promise<number[]> {
  const now = await screenPixels();
  const { left, right, top, bottom, width } = frame.getBoundingClientRect();
  const spots = [[right + 5, (top + bottom) / 2], [left + width * 0.25, bottom + 8], [left + width * 0.75, bottom + 8]].map(([x, y]) => [Math.round(x ?? 0), Math.round(y ?? 0)] as const);
  return spots.map(([x, y]) => light(bare(x, y)) - light(now(x, y)));
}

const shaded = (darker: number[]): boolean => darker.every((each) => each >= DARKER);

describe('a book\'s panel', () => {
  it('casts its shadow floating with its bars', async () => {
    book = await floatingBook(RECT, { page: 3 });
    const bare = await bareMap(book.frame);
    const darker = await shade(book.frame, bare);
    expect(shaded(darker), `darker by ${darker.join(', ')}`).toBe(true);
  });

  it('casts its shadow in Zen mode at rest, with a bar or the side panel shown, and while a bar fades', async () => {
    const zen = await zenBook(RECT, { page: 3 });
    book = zen;
    const box = zen.frame.getBoundingClientRect();
    await pointAt(box.right - 120, box.bottom - 120);
    await wait(SETTLED_MS);
    const bare = await bareMap(zen.frame);
    const states: Record<string, number[]> = {};
    states.rest = await shade(zen.frame, bare);
    await pointAt(box.left + box.width / 2, box.top + 12);
    await wait(SETTLED_MS);
    states.top = await shade(zen.frame, bare);
    await pointAt(box.right - 120, box.bottom - 120);
    await wait(60);
    states.fading = await shade(zen.frame, bare);
    await pointAt(...middleOf(zen.part('bar')!));
    await wait(SETTLED_MS);
    states.bar = await shade(zen.frame, bare);
    await userEvent.click(zen.frame.querySelector<HTMLElement>(`[aria-label="${t('reader.side.show')}"]`)!);
    await pointAt(...middleOf(zen.part('side')!));
    await wait(SETTLED_MS);
    states.side = await shade(zen.frame, bare);
    expect(Object.fromEntries(Object.entries(states).map(([state, darker]) => [state, shaded(darker)])), JSON.stringify(states)).toEqual({ rest: true, top: true, fading: true, bar: true, side: true });
  });
});
