import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { act } from 'react';
import '../../styles/importer.scss';
import { t, type MessageKey } from '../../src/i18n';
import { box } from '../support/bookOnlyPanel';
import { screenPixels } from '../support/screenPixels';
import { openToolBook, type ToolBook, type ToolBookPlace } from '../support/toolBook';

/**
 * The tools over the pages as the reader lays them out, the two pages of a spread touching at the spine: each tool's
 * layer is its page's box, a token's square given at a page's corners stands on them, and the box to show to players,
 * drawn from beyond a page's corner, stops on it, its edge drawn there on screen.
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
      const shows: unknown[] = [];
      const sheets = pages(opened);
      for (const sheet of sheets) {
        const layer = opened.host.querySelector<HTMLElement>('.asi-show-layer');
        if (!layer) throw new Error('no show layer');
        const [left, top, right] = box(sheet);
        // From beyond the corner at the spine where there is one (the left page's right), else at the page's left, where
        // the reading area leaves room beside the page.
        const spineAtRight = sheets.length === 2 && sheet === sheets[0];
        const [fromX, toX, edgeX] = spineAtRight ? [right + 12, right - 140, Math.ceil(right)] : [left - 12, left + 140, Math.floor(left) - 1];
        act(() => {
          layer.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 1, clientX: fromX, clientY: top - 12 }));
          layer.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 1, clientX: toX, clientY: top + 110 }));
          layer.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0, pointerId: 1, clientX: toX, clientY: top + 110 }));
        });
        await settle(200);
        const area = sheet.querySelector('.asi-show-area');
        const pixel = await screenPixels();
        const at = area ? box(area) : [];
        // The box's edge, drawn just outside it, beside the page's edge on screen, dimmed where it lies over the other page
        // of two. Above the page it is not seen where the page touches the top of the reading area, which clips it, nor
        // beside a page edge that touches its side.
        shows.push([off(box(layer), box(sheet)), off([spineAtRight ? (at[2] ?? 0) : (at[0] ?? 0), at[1] ?? 0], [spineAtRight ? right : left, top]), accentHue(pixel(edgeX, Math.round(top) + 30))]);
      }
      expect([tokens, shows]).toEqual([shown.map(() => [[0, 0, 0, 0], [0, 0], [0, 0]]), shown.map(() => [[0, 0, 0, 0], [0, 0], true])]);
    });
  }
});
