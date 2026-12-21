import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { act } from 'react';
import '../../styles/importer.scss';
import type { Rect } from '../../src/geometry/rect';
import { t } from '../../src/i18n';
import { box } from '../support/bookOnlyPanel';
import { near, screenPixels, type Rgb } from '../support/screenPixels';
import { openToolBook, PAGES, type ToolBook } from '../support/toolBook';
import { bookPages, PAGE } from './pageTurnScene';

/**
 * Showing a piece of a page to the players over a real book in its panel: the picture Atlas is handed is the piece of
 * the page the box covers, drawn from the PDF at its own scale, with nothing of what the reader lays over the page; the
 * tool comes and goes without a page pixel moved.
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

const settle = (ms = 500): Promise<void> => act(async () => new Promise((done) => setTimeout(done, ms)));

function element<E extends Element = HTMLElement>(root: ParentNode, selector: string): E {
  const found = root.querySelector<E>(selector);
  if (!found) throw new Error(`no ${selector}`);
  return found;
}

const tool = (opened: ToolBook): HTMLButtonElement => element<HTMLButtonElement>(opened.host, `.asi-reader-tools [aria-label="${t('reader.tool.show')}"]`);

/** Where a point of page `at` (in points) is on screen. */
function onScreen(opened: ToolBook, at: number, x: number, y: number): [number, number] {
  const [left, top, right, bottom] = box(element(opened.host, `.asi-reader-page[data-reader-page="${at}"]`));
  return [left + (x / PAGE.width) * (right - left), top + (y / PAGE.height) * (bottom - top)];
}

/** A drag on page `at` from one point to another, in points. */
function drag(opened: ToolBook, at: number, from: readonly [number, number], to: readonly [number, number]): void {
  const layer = element(opened.host, `.asi-reader-page[data-reader-page="${at}"] .asi-show-layer`);
  const [x0, y0] = onScreen(opened, at, ...from);
  const [x1, y1] = onScreen(opened, at, ...to);
  act(() => {
    layer.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 1, clientX: x0, clientY: y0 }));
    layer.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 1, clientX: x1, clientY: y1 }));
    layer.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0, pointerId: 1, clientX: x1, clientY: y1 }));
  });
}

/** The pixels of a picture, read back. */
async function pixelsOf(bitmap: ImageBitmap): Promise<(x: number, y: number) => Rgb> {
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('no canvas');
  context.drawImage(bitmap, 0, 0);
  const { data } = context.getImageData(0, 0, bitmap.width, bitmap.height);
  return (x, y) => {
    const at = (y * bitmap.width + x) * 4;
    return [data[at] ?? 0, data[at + 1] ?? 0, data[at + 2] ?? 0];
  };
}

/** The area shown here: a heading and the start of a column of the fourth page, under a highlight. */
const AREA: Rect = [40, 60, 300, 200];
const HIGHLIGHT: Rect = [60, 90, 200, 110];
/** A highlight's yellow on the page, as the reader lays it over the print. */
const YELLOW = (colour: Rgb): boolean => colour[2] < colour[0] - 60 && colour[2] < colour[1] - 60;

describe('showing a piece of a page to the players', () => {
  it('hands Atlas the piece the box covers, drawn from the PDF at its own scale, without the highlight lying on it', async () => {
    book = await openToolBook({ mode: 'floating', width: 1100, height: 700, page: 3 });
    act(() => book?.job.reader.edit({ type: 'highlight', highlight: { id: 'h1', page: 3, rects: [HIGHLIGHT], text: 'gate', color: 'yellow', createdAt: 1 } }));
    await settle();
    // Along the highlight's foot, below the heading's letters, which the print darkens wherever they fall.
    const seen = await screenPixels();
    expect([80, 105, 130, 155, 180].some((x) => YELLOW(seen(...onScreen(book!, 3, x, 108))))).toBe(true);

    act(() => tool(book!).click());
    await settle(100);
    drag(book, 3, [AREA[0], AREA[1]], [AREA[2], AREA[3]]);
    await settle(100);
    act(() => element<HTMLButtonElement>(book!.host, '.asi-show-area__show').click());
    await act(async () => {
      for (let tries = 0; tries < 100 && book?.shown.length === 0; tries++) await new Promise((done) => setTimeout(done, 20));
    });

    const [shown] = book.shown;
    const [region] = book.regions;
    if (!shown || !region) throw new Error('nothing was shown');
    const head = new Uint8Array(shown.image.slice(0, 12));
    expect([book.shown.length, shown.name, String.fromCharCode(...head.slice(8, 12)), region.page]).toEqual([1, t('reader.show.name', { book: 'Book', page: 4 }), 'WEBP', 3]);
    region.rect.forEach((value, at) => expect(value).toBeCloseTo(AREA[at] ?? -1, 0));
    // Three times 100 %, four pixels a point: the area of 260 by 140 points is 1,040 by 560 pixels.
    const picture = await createImageBitmap(new Blob([shown.image]));
    expect([picture.width, picture.height, region.scale]).toEqual([1040, 560, 4]);

    // The same piece of the page, cut from the page's own picture at the same size.
    const source = (await bookPages(PAGES))[3]?.bitmap;
    if (!source) throw new Error('no page');
    const across = source.width / PAGE.width;
    const [x0, y0, x1, y1] = region.rect as Rect;
    const expected = await pixelsOf(await createImageBitmap(source, x0 * across, y0 * across, (x1 - x0) * across, (y1 - y0) * across, { resizeWidth: picture.width, resizeHeight: picture.height, resizeQuality: 'high' }));
    const got = await pixelsOf(picture);
    let unlike = 0;
    let all = 0;
    for (let y = 0; y < picture.height; y += 2) {
      for (let x = 0; x < picture.width; x += 2) {
        all++;
        if (!near(got(x, y), expected(x, y), 24)) unlike++;
      }
    }
    expect(unlike / all).toBeLessThan(0.01);
    // Where the highlight lies on the page, the picture has the page's own colours.
    const at = (value: number, from: number): number => Math.round((value - from) * region.scale);
    expect(YELLOW(got(at(130, x0), at(100, y0)))).toBe(false);
    expect(near(got(at(130, x0), at(100, y0)), expected(at(130, x0), at(100, y0)), 24)).toBe(true);

    // Shown, the box goes and the tool stays on for the next; its button takes the handout back.
    expect([book.host.querySelector('.asi-show-area'), book.host.querySelector('.asi-show-layer') !== null, book.host.querySelector(`.asi-reader-tools [aria-label="${t('reader.show.takeBack')}"]`) !== null]).toEqual([null, true, true]);
    // A handout is shown, so that button wears the look of a tool that is on.
    expect(book.host.querySelector(`.asi-reader-tools [aria-label="${t('reader.show.takeBack')}"]`)?.hasAttribute('data-on')).toBe(true);
  });

  for (const [width, layout] of [[1100, 'spread'], [534, 'single']] as const) {
    it(`comes and goes without a page rendered again, and leaves every pixel of the pages and the reader's bar but Zen mode's button, and every button of the top row, where it was, ${width} px`, async () => {
      book = await openToolBook({ mode: 'floating', width, height: 700, page: 3, layout });
      await settle();
      const canvases = (): HTMLCanvasElement[] => [...book!.host.querySelectorAll<HTMLCanvasElement>('.asi-reader-page canvas.asi-book-page__canvas')];
      const before = canvases();
      const rendered = book.renders.length;
      const regions = [...book.host.querySelectorAll('.asi-reader-page, .asi-reader-bar')].map((each) => box(each));
      const buttons = (): number[][] => [...book!.host.querySelectorAll('.asi-book-header button')].map((each) => box(each).map(Math.round));
      const placed = buttons();
      // Zen mode's button gives way while a tool is on, where it stands: nothing else of the bar may change.
      const zen = book.host.querySelector(`.asi-reader-bar [aria-label="${t('reader.bookOnly.on')}"]`);
      const [zx0, zy0, zx1, zy1] = zen ? box(zen) : [0, 0, 0, 0];
      const spots = async (): Promise<Rgb[]> => {
        const pixel = await screenPixels();
        return regions.flatMap(([left, top, right, bottom]) => {
          const row: Rgb[] = [];
          for (let y = Math.ceil(top); y < bottom; y += 4) for (let x = Math.ceil(left); x < right; x += 4) if (x < zx0 || x > zx1 || y < zy0 || y > zy1) row.push(pixel(x, y));
          return row;
        });
      };
      const shown = await spots();
      for (const pressed of ['true', 'false']) {
        act(() => tool(book!).click());
        await settle();
        const now = await spots();
        expect([tool(book).getAttribute('aria-pressed'), canvases().every((each, at) => each === before[at]), book.renders.length, now.filter((colour, at) => !near(colour, shown[at] ?? [-9, -9, -9], 2)).length, buttons()]).toEqual([pressed, true, rendered, 0, placed]);
      }
    });
  }
});

describe('the button of the piece to show', () => {
  /** The button's and its box's places after a box is drawn on the fourth page. */
  async function drawn(area: Rect): Promise<{ button: HTMLButtonElement; at: readonly number[]; frame: readonly number[]; sheet: readonly number[] }> {
    book = await openToolBook({ mode: 'floating', width: 1100, height: 700, page: 3 });
    await settle();
    act(() => tool(book!).click());
    await settle(100);
    drag(book, 3, [area[0], area[1]], [area[2], area[3]]);
    await settle(200);
    const button = element<HTMLButtonElement>(book.host, '.asi-show-area__show');
    return { button, at: box(button), frame: box(element(book.host, '.asi-show-area')), sheet: box(element(book.host, '.asi-reader-page[data-reader-page="3"] .asi-show-layer')) };
  }
  const centre = (of: readonly number[]): number => ((of[0] ?? 0) + (of[2] ?? 0)) / 2;

  it('stands centred under its box, in the look of a plain button and not the accent', async () => {
    const { button, at, frame } = await drawn([120, 200, 320, 360]);
    expect(button.getAttribute('data-place')).toBe('below');
    expect(Math.abs(centre(at) - centre(frame))).toBeLessThan(1);
    expect(at[1]).toBeGreaterThan(frame[3] ?? Infinity);
    expect([button.classList.contains('btn--secondary'), button.classList.contains('btn--default')]).toEqual([true, false]);
  });

  it('stands centred over its box where the page ends too soon below it', async () => {
    const { button, at, frame } = await drawn([120, PAGE.height - 220, 320, PAGE.height - 4]);
    expect(button.getAttribute('data-place')).toBe('above');
    expect(Math.abs(centre(at) - centre(frame))).toBeLessThan(1);
    expect(at[3]).toBeLessThan(frame[1] ?? -Infinity);
  });

  it('stays on the page beside a narrow box at the page\'s edge, and inside a box as tall as the page', async () => {
    const narrow = await drawn([2, 200, 30, 360]);
    expect(narrow.at[0]).toBeGreaterThanOrEqual((narrow.sheet[0] ?? 0) + 7);
    await book?.unmount();
    const tall = await drawn([120, 4, 320, PAGE.height - 4]);
    expect(tall.button.getAttribute('data-place')).toBe('inside');
    expect([(tall.at[1] ?? 0) > (tall.frame[1] ?? 0), (tall.at[3] ?? Infinity) < (tall.frame[3] ?? 0)]).toEqual([true, true]);
  });
});
