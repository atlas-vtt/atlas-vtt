import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { act } from 'react';
import '../../styles/importer.scss';
import { t, type MessageKey } from '../../src/i18n';
import { box } from '../support/bookOnlyPanel';
import { screenPixels } from '../support/screenPixels';
import { openToolBook, type ToolBook, type ToolBookPlace } from '../support/toolBook';

/**
 * The tools over the pages as the reader lays them out, the two pages of a spread touching at the spine: each page's
 * token layer is its page's box, a token's square given at a page's corners stands on them, and the box to show to players
 * is drawn over all the pages in view as one: from beyond their corners it stops on them, its edge drawn there on
 * screen, and over the spine it goes on.
 */

/** The accent's hue, at any light: blue well above red and green, as no paper, print or shade of it is. */
const accentHue = ([red, green, blue]: readonly number[]): boolean => (blue ?? 0) > (red ?? 0) + 30 && (blue ?? 0) > (green ?? 0) + 30;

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
const pages = (opened: ToolBook): HTMLElement[] => [...opened.host.querySelectorAll<HTMLElement>('.asi-reader-page')];
const tool = (opened: ToolBook, label: MessageKey): void => act(() => opened.host.querySelector<HTMLElement>(`.asi-reader-tools [aria-label="${t(label)}"]`)?.click());
/** How far `inner`'s box lies from `outer`'s, edge by edge, in whole pixels. */
const off = (inner: readonly number[], outer: readonly number[]): number[] => inner.map((edge, at) => Math.round(Math.abs(edge - (outer[at] ?? 0))));

const PLACES: readonly (readonly [string, ToolBookPlace])[] = [
  ['534, one page', { mode: 'floating', width: 534, height: 640, layout: 'single' }],
  ['704, one page', { mode: 'floating', width: 704, height: 700 }],
  ['1100, one page', { mode: 'floating', width: 1100, height: 700, layout: 'single' }],
  ['1100, two pages', { mode: 'floating', width: 1100, height: 700 }],
];

describe('the tools over the pages', () => {
  for (const [name, place] of PLACES) {
    it(`lay their squares and boxes on the pages they are drawn for, ${name}`, async () => {
      book = await openToolBook({ ...place, page: 3 });
      const opened = book;
      await settle();
      tool(opened, 'reader.tool.tokens');
      await settle(100);
      const work = opened.job.tokens;
      if (!work) throw new Error('no token work');
      const shown = pages(opened).map((each) => Number(each.dataset['readerPage']));
      act(() => {
        for (const at of shown) {
          const { width, height } = opened.job.document.pageSize(at);
          work.book.edit({ type: 'addToken', crop: { page: at, rect: [0, 0, 120, 120] }, name: `Top ${at}` });
          work.book.edit({ type: 'addToken', crop: { page: at, rect: [width - 120, height - 120, width, height] }, name: `Bottom ${at}` });
        }
      });
      await settle();
      const tokens = pages(opened).map((sheet) => {
        const edges = box(sheet);
        const layer = sheet.querySelector('.asi-token-layer');
        const [top, bottom] = [...sheet.querySelectorAll('.asi-book-token')].map((square) => box(square));
        return [off(layer ? box(layer) : [], edges), off((top ?? []).slice(0, 2), edges.slice(0, 2)), off((bottom ?? []).slice(2), edges.slice(2))];
      });
      tool(opened, 'reader.tool.tokens');
      tool(opened, 'reader.tool.show');
      await settle();
      const sheets = pages(opened);
      // One layer over all there is in view, so a box can go from one page of a spread to the other.
      const layer = opened.host.querySelector<HTMLElement>('.asi-show-layer');
      if (!layer) throw new Error('no show layer');
      const edges = sheets.map((sheet) => box(sheet));
      const spread = [Math.min(...edges.map(([left]) => left ?? 0)), edges[0]?.[1] ?? 0, Math.max(...edges.map(([, , right]) => right ?? 0)), edges[0]?.[3] ?? 0];
      const [left = 0, top = 0, right = 0] = spread;
      const drawn = async (fromX: number, toX: number): Promise<readonly number[]> => {
        act(() => {
          layer.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 1, clientX: fromX, clientY: top - 12 }));
          layer.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 1, clientX: toX, clientY: top + 110 }));
          layer.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0, pointerId: 1, clientX: toX, clientY: top + 110 }));
        });
        await settle(200);
        const area = opened.host.querySelector('.asi-show-area');
        return area ? box(area) : [];
      };
      // The box's edge is drawn just outside it: at a page's own edge it is seen where the reading area leaves room beside
      // the page, which two pages do not.
      const edgeSeen = async (x: number): Promise<boolean> => accentHue((await screenPixels())(x, Math.round(top) + 30));
      const two = sheets.length === 2;
      const atLeft = await drawn(left - 12, left + 140);
      const leftSeen = two || await edgeSeen(Math.floor(left) - 1);
      const atRight = await drawn(right + 12, right - 140);
      // Over the spine it is one box; over a page alone, the page's middle is as good.
      const middle = Math.round((left + right) / 2);
      const across = await drawn(middle - 60, middle + 60);
      const shows = [off(box(layer), spread), off(atLeft.slice(0, 2), [left, top]), leftSeen, off(atRight.slice(1, 3), [top, right]), off(across, [middle - 60, top, middle + 60, top + 110]), await edgeSeen(middle - 61)];
      expect([tokens, shows]).toEqual([shown.map(() => [[0, 0, 0, 0], [0, 0], [0, 0]]), [[0, 0, 0, 0], [0, 0], true, [0, 0], [0, 0, 0, 0], true]]);
    });
  }
});
