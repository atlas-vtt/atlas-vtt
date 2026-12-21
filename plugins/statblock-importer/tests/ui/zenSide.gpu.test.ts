import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import '../../styles/importer.scss';
import { t } from '../../src/i18n';
import { screenPixels, type Rgb } from '../support/screenPixels';
import { middleOf, pointAt, SETTLED_MS, shownParts, wait, zenBook, type ZenBook } from '../support/zenBook';

/**
 * The side panel of a book in Zen mode, shown by the pointer over its place: every control in it works, the switch
 * between its lists and a row that turns the pages, and it stays while the pointer is on it, wide and compact. It is a
 * sheet over the pages with rounded corners, where the page shows past its curve.
 */

let zen: ZenBook | null = null;

beforeAll(async () => {
  await page.viewport(1500, 1000);
});

afterEach(async () => {
  await zen?.books.dispose();
  zen = null;
});

const OUTLINE = [{ title: 'Chapter one', page: 2, top: null, children: [] }, { title: 'Chapter two', page: 5, top: null, children: [] }];
const WIDE = { x: 300, y: 80, width: 1000, height: 700 };
/** A single page in Zen mode at this height is too narrow for the side panel beside it: the reader is compact. */
const COMPACT = { x: 300, y: 80, width: 600, height: 700 };

/** Opens the side panel by the reader's bar's switch and puts the pointer over it. */
async function openSide(book: ZenBook): Promise<HTMLElement> {
  await pointAt(...middleOf(book.part('bar')!));
  await wait(SETTLED_MS);
  await userEvent.click(book.frame.querySelector<HTMLElement>(`[aria-label="${t('reader.side.show')}"]`)!);
  await wait(SETTLED_MS);
  const side = book.part('side');
  if (!side) throw new Error('no side panel');
  await pointAt(...middleOf(side, 0.7));
  await wait(SETTLED_MS);
  return side;
}

const chosenList = (side: HTMLElement): string | null => side.querySelector('[role="radio"][aria-checked="true"]')?.textContent ?? null;

describe('the side panel of a book in Zen mode', () => {
  for (const [name, rect, layout] of [['wide', WIDE, 'spread'], ['compact', COMPACT, 'single']] as const) {
    it(`switches its lists and turns the pages from a row, and stays while the pointer is on it, ${name}`, async () => {
      zen = await zenBook(rect, { outline: OUTLINE, page: 0, layout });
      if (layout === 'single') expect(zen.frame.querySelector('.asi-reader')?.hasAttribute('data-compact'), 'compact').toBe(true);
      const side = await openSide(zen);
      const lists: (string | null)[] = [chosenList(side)];
      for (const list of ['bookmarks', 'highlights', 'contents'] as const) {
        const tab = [...(zen.part('side') ?? side).querySelectorAll<HTMLElement>('[role="radio"]')].find((each) => each.textContent === t(`reader.side.${list}`));
        if (!tab) throw new Error(`no ${list}`);
        await userEvent.click(tab);
        await wait(SETTLED_MS);
        lists.push(chosenList(zen.part('side') ?? side));
      }
      expect(lists).toEqual((['contents', 'bookmarks', 'highlights', 'contents'] as const).map((list) => t(`reader.side.${list}`)));
      const row = [...zen.part('side')!.querySelectorAll<HTMLElement>('button.asi-reader-side__row')].find((each) => each.textContent?.includes('Chapter two'));
      if (!row) throw new Error('no row');
      await userEvent.click(row);
      await wait(800);
      expect([zen.job.reader.store.getState().page, shownParts(zen)]).toEqual([5, ['side']]);
    });
  }

  it('is a sheet rounded at every corner, where the page shows past its curve', async () => {
    zen = await zenBook(WIDE, { page: 3 });
    const side = await openSide(zen);
    const style = getComputedStyle(side);
    const radii = [style.borderTopLeftRadius, style.borderTopRightRadius, style.borderBottomRightRadius, style.borderBottomLeftRadius].map((each) => Number.parseFloat(each));
    expect(radii.every((each) => each >= 6), `radii ${radii.join(' ')}`).toBe(true);
    const pixel = await screenPixels();
    const { left, top, right, bottom } = side.getBoundingClientRect();
    const ground: Rgb = pixel(Math.round((left + right) / 2), Math.round(bottom - 4));
    const corners = [[left + 1, top + 1], [right - 2, top + 1], [right - 2, bottom - 2], [left + 1, bottom - 2]].map(([x, y]) => pixel(Math.round(x ?? 0), Math.round(y ?? 0)));
    const far = (a: Rgb, b: Rgb): boolean => a.some((channel, at) => Math.abs(channel - (b[at] ?? 0)) > 24);
    expect(corners.map((corner) => far(corner, ground)), `corners ${JSON.stringify(corners)} against the sheet ${JSON.stringify(ground)}`).toEqual([true, true, true, true]);
  });

  it('can be resized horizontally in Zen mode without moving the panel or hiding the sidebar', async () => {
    zen = await zenBook(WIDE, { outline: OUTLINE, page: 0, layout: 'spread' });
    const side = await openSide(zen);
    const frameBefore = zen.frame.getBoundingClientRect();
    const widthBefore = side.getBoundingClientRect().width;
    const handle = side.querySelector<HTMLElement>('.asi-reader-side__resize');
    if (!handle) throw new Error('no resize handle');
    const box = handle.getBoundingClientRect();
    const startX = Math.round(box.left + box.width / 2);
    const y = Math.round(box.top + box.height / 2);
    handle.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, pointerId: 1, clientX: startX, clientY: y }));
    handle.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, cancelable: true, button: 0, pointerId: 1, clientX: startX + 100, clientY: y }));
    await wait(120);
    // Sidebar stays visible while dragging.
    expect(shownParts(zen)).toContain('side');
    handle.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, button: 0, pointerId: 1, clientX: startX + 100, clientY: y }));
    await wait(SETTLED_MS);
    const frameAfter = zen.frame.getBoundingClientRect();
    const widthAfter = (zen.part('side') ?? side).getBoundingClientRect().width;
    expect(Math.abs(frameAfter.left - frameBefore.left)).toBeLessThanOrEqual(0.5);
    expect(Math.round(widthAfter - widthBefore)).toBe(100);
  });
});
