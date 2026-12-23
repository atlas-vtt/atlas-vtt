import { afterEach, beforeAll, describe, it } from 'vitest';
import { page } from 'vitest/browser';
import { act } from 'react';
import '../../styles/importer.scss';
import { t } from '../../src/i18n';
import { box } from '../support/bookOnlyPanel';
import { openToolBook, type Theme, type ToolBook, type ToolBookPlace } from '../support/toolBook';
import { PAGE } from './pageTurnScene';

/**
 * The show tool with a box drawn on a page, and while Atlas shows it, in a floating, a narrow and a full panel and in
 * Zen mode, in a dark and a light theme (screenshots, for the eye: nothing here is asserted).
 */

let book: ToolBook | null = null;

beforeAll(async () => {
  await page.viewport(1280, 800);
  document.body.style.cssText = 'margin: 0; background: rgb(47 93 58)';
  // A pointer made by a test is no pointer the browser holds, so it cannot be captured.
  Object.defineProperty(Element.prototype, 'setPointerCapture', { configurable: true, value: () => undefined });
});

afterEach(async () => {
  await book?.unmount();
  book = null;
});

const settle = (ms = 400): Promise<void> => act(async () => new Promise((done) => setTimeout(done, ms)));

/** The tool on and a box over the heading and the first lines of the page `at`, in points. */
async function boxed(opened: ToolBook, at: number): Promise<void> {
  act(() => opened.host.querySelector<HTMLButtonElement>(`.asi-reader-tools [aria-label="${t('reader.tool.show')}"]`)?.click());
  await settle(100);
  const sheet = opened.host.querySelector(`.asi-reader-page[data-reader-page="${at}"]`);
  const layer = opened.host.querySelector('.asi-show-layer');
  if (!sheet || !layer) throw new Error('no layer');
  const [left, top, right, bottom] = box(sheet);
  const point = (x: number, y: number): { clientX: number; clientY: number } => ({ clientX: left + (x / PAGE.width) * (right - left), clientY: top + (y / PAGE.height) * (bottom - top) });
  act(() => layer.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 1, ...point(40, 60) })));
  act(() => layer.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 1, ...point(320, 330) })));
  act(() => layer.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0, pointerId: 1, ...point(320, 330) })));
  await settle();
}

const PLACES: readonly (readonly [string, ToolBookPlace])[] = [
  ['floating', { mode: 'floating', width: 1100, height: 700 }],
  ['narrow', { mode: 'floating', width: 640, height: 640, layout: 'single' }],
  ['full', { mode: 'full' }],
  ['zen', { mode: 'floating', width: 1100, height: 700, bookOnly: true }],
];

describe('a piece of a page about to be shown to the players (screenshots)', () => {
  for (const theme of ['dark', 'light'] as const satisfies readonly Theme[]) {
    for (const [name, place] of PLACES) {
      it(`${name}, ${theme}`, async () => {
        book = await openToolBook({ ...place, theme, page: 3, holdShow: true });
        await settle();
        await boxed(book, 3);
        await page.screenshot({ path: `__screenshots__/show-${name}-${theme}-box.png` });
        if (name !== 'floating') return;
        act(() => book?.host.querySelector<HTMLButtonElement>('.asi-show-area__show')?.click());
        await settle(200);
        await page.screenshot({ path: `__screenshots__/show-${name}-${theme}-busy.png` });
        book.letShow();
        await settle();
        await page.screenshot({ path: `__screenshots__/show-${name}-${theme}-after.png` });
      });
    }
  }
});
