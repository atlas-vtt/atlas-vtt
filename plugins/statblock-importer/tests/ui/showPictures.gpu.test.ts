import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { act } from 'react';
import '../../styles/importer.scss';
import type { Rect } from '../../src/geometry/rect';
import { t } from '../../src/i18n';
import type { ImageDraw } from '../../src/source/pdfTypes';
import { box } from '../support/bookOnlyPanel';
import { screenPixels, type Rgb } from '../support/screenPixels';
import { openToolBook, type ToolBook } from '../support/toolBook';
import { PAGE } from './pageTurnScene';

/**
 * The show tool's pictures, on a real book in its panel whose fourth page draws a picture, a picture cut into three
 * strips, a small ornament and its paper: the picture under the pointer is marked in its place, deeper pressed; a press
 * on it shows it at once and keeps the tool on, so a press on another shows that in its place; a drag from it draws the
 * box, which waits for its button; the paper and the ornament are no pictures, and the strips are one.
 */

const PICTURE: Rect = [60, 300, 280, 480];
const STRIPS: readonly Rect[] = [[330, 300, 560, 360], [330, 360.5, 560, 420], [330, 419.5, 560, 480]];
const ORNAMENT: Rect = [290, 40, 320, 70];
const draw = (rect: Rect): ImageDraw => ({ bbox: rect, visible: rect, kind: 'image' });
const DRAWS: readonly ImageDraw[] = [draw([0, 0, PAGE.width, PAGE.height]), draw(PICTURE), ...STRIPS.map(draw), draw(ORNAMENT)];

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

const settle = (ms = 300): Promise<void> => act(async () => new Promise((done) => setTimeout(done, ms)));

function element<E extends Element = HTMLElement>(root: ParentNode, selector: string): E {
  const found = root.querySelector<E>(selector);
  if (!found) throw new Error(`no ${selector}`);
  return found;
}

/** The book at its fourth page with the show tool on, the page's pictures known. */
async function opened(layout: 'single' | 'spread' = 'single'): Promise<ToolBook> {
  book = await openToolBook({ mode: 'floating', width: 1100, height: 720, page: 3, layout, imageDraws: { 3: DRAWS } });
  await settle();
  act(() => element<HTMLButtonElement>(book!.host, `.asi-reader-tools [aria-label="${t('reader.tool.show')}"]`).click());
  await settle();
  return book;
}

/** Where a point of the fourth page (in points) is on screen. */
function onScreen(one: ToolBook, x: number, y: number): [number, number] {
  const [left, top, right, bottom] = box(element(one.host, '.asi-reader-page[data-reader-page="3"]'));
  return [left + (x / PAGE.width) * (right - left), top + (y / PAGE.height) * (bottom - top)];
}

function pointer(one: ToolBook, type: string, at: readonly [number, number], button = 0): void {
  const layer = element(one.host, '.asi-reader-page[data-reader-page="3"] .asi-show-layer');
  act(() => void layer.dispatchEvent(new PointerEvent(type, { bubbles: true, button, pointerId: 1, clientX: at[0], clientY: at[1] })));
}

const mark = (one: ToolBook): Element | null => one.host.querySelector('.asi-show-picture');

/** The place on screen in page points, rounded, of the mark of the picture under the pointer, or of `selector`'s. */
function markRect(one: ToolBook, selector = '.asi-show-picture'): number[] | null {
  const shown = one.host.querySelector(selector);
  if (!shown) return null;
  const [left, top, right, bottom] = box(element(one.host, '.asi-reader-page[data-reader-page="3"]'));
  const [x0, y0, x1, y1] = box(shown);
  return [((x0 - left) / (right - left)) * PAGE.width, ((y0 - top) / (bottom - top)) * PAGE.height, ((x1 - left) / (right - left)) * PAGE.width, ((y1 - top) / (bottom - top)) * PAGE.height].map(Math.round);
}

async function shownOnce(one: ToolBook, times = 1): Promise<void> {
  await act(async () => {
    for (let tries = 0; tries < 100 && one.shown.length < times; tries++) await new Promise((done) => setTimeout(done, 20));
  });
}

const light = ([red, green, blue]: Rgb): number => 0.3 * red + 0.59 * green + 0.11 * blue;

describe('the pictures of a page in the show tool', () => {
  it('marks the picture under the pointer in its place, deeper while pressed, and shows it at once on a press, which keeps the tool on', async () => {
    const one = await opened();
    const centre = onScreen(one, 170, 390);
    const before = (await screenPixels())(...centre.map(Math.round) as [number, number]);
    pointer(one, 'pointermove', centre);
    await settle();
    const over = [markRect(one), (await screenPixels())(...centre.map(Math.round) as [number, number])] as const;
    pointer(one, 'pointerdown', centre);
    await settle();
    const pressed = [mark(one)?.hasAttribute('data-pressed'), (await screenPixels())(...centre.map(Math.round) as [number, number])] as const;
    const started = performance.now();
    pointer(one, 'pointerup', centre);
    await shownOnce(one);
    const took = performance.now() - started;
    const region = one.regions.at(-1);
    expect([over[0], Math.abs(light(over[1]) - light(before)) > 4, pressed[0], Math.abs(light(pressed[1]) - light(over[1])) > 4]).toEqual([PICTURE, true, true, true]);
    expect([one.shown.length, region?.page, region?.rect.map(Math.round), region?.scale, one.host.querySelector('.asi-show-layer') !== null, took < 1000]).toEqual([1, 3, PICTURE, 4, true, true]);
    expect(one.host.querySelector(`.asi-reader-tools [aria-label="${t('reader.show.takeBack')}"]`)).not.toBeNull();
  });

  it('shows another picture in the place of the one shown, with no dismissing between, and marks the one shown faintly', async () => {
    const one = await opened();
    pointer(one, 'pointerdown', onScreen(one, 170, 390));
    pointer(one, 'pointerup', onScreen(one, 170, 390));
    await shownOnce(one);
    await settle();
    const first = markRect(one, '.asi-show-shown');
    pointer(one, 'pointermove', onScreen(one, 440, 400));
    pointer(one, 'pointerdown', onScreen(one, 440, 400));
    pointer(one, 'pointerup', onScreen(one, 440, 400));
    await shownOnce(one, 2);
    await settle();
    expect([first, one.shown.length, one.regions.at(-1)?.rect.map(Math.round), one.handout.shown(), markRect(one, '.asi-show-shown')]).toEqual([PICTURE, 2, [330, 300, 560, 480], true, [330, 300, 560, 480]]);
    act(() => element<HTMLButtonElement>(one.host, `.asi-reader-tools [aria-label="${t('reader.show.takeBack')}"]`).click());
    await settle();
    expect([one.handout.shown(), one.host.querySelector('.asi-show-shown'), element(one.host, `.asi-reader-tools [aria-label="${t('reader.tool.show')}"]`).getAttribute('aria-pressed')]).toEqual([false, null, 'true']);
  });

  it('draws the box from a drag begun on a picture, and sends nothing until its button is pressed', async () => {
    const one = await opened();
    pointer(one, 'pointermove', onScreen(one, 100, 320));
    pointer(one, 'pointerdown', onScreen(one, 100, 320));
    pointer(one, 'pointermove', onScreen(one, 103, 322));
    const still = mark(one) !== null;
    pointer(one, 'pointermove', onScreen(one, 240, 450));
    pointer(one, 'pointerup', onScreen(one, 240, 450));
    await settle(200);
    const area = one.host.querySelector('.asi-show-area');
    const sentBefore = one.shown.length;
    act(() => element<HTMLButtonElement>(one.host, '.asi-show-area__show').click());
    await shownOnce(one);
    expect([still, area !== null, mark(one), sentBefore, one.shown.length, one.regions.at(-1)?.rect.map(Math.round)]).toEqual([true, true, null, 0, 1, [100, 320, 240, 450]]);
  });

  it('takes strips as one picture, and neither the page\'s paper nor a small ornament as any', async () => {
    const one = await opened();
    pointer(one, 'pointermove', onScreen(one, 440, 400));
    await settle();
    const strips = markRect(one);
    pointer(one, 'pointermove', onScreen(one, 305, 55));
    await settle();
    const ornament = mark(one);
    pointer(one, 'pointermove', onScreen(one, 300, 650));
    await settle();
    expect([strips, ornament, mark(one)]).toEqual([[330, 300, 560, 480], null, null]);
  });

  it('marks the picture in its place on two pages zoomed in, as the page is scaled', async () => {
    const one = await opened('spread');
    act(() => element<HTMLButtonElement>(one.host, `[aria-label="${t('book.zoomIn')}"]`).click());
    await settle(600);
    pointer(one, 'pointermove', onScreen(one, 170, 390));
    await settle();
    expect(markRect(one)).toEqual(PICTURE);
  });
});
