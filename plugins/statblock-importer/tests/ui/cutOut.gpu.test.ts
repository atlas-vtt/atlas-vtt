import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { act } from 'react';
import '../../styles/importer.scss';
import type { Rect } from '../../src/geometry/rect';
import { t } from '../../src/i18n';
import type { Crop } from '../../src/scanJob/book/bookDraft';
import { DISC, drawnFigures } from '../support/drawnFigure';
import type { PageDraws } from '../support/pagePictures';
import { openToolBook, type ToolBook } from '../support/toolBook';
import { PAGE } from './pageTurnScene';

/**
 * A figure cut out of a page, in the real reader: its outline lies on the figure's edge, a brush's stroke lands where the
 * pointer drew it at every zoom, and once a figure has come into the list nothing of the way there is left.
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

const settle = (ms: number): Promise<void> => act(async () => new Promise((done) => setTimeout(done, ms)));

function element<E extends Element = HTMLElement>(root: ParentNode, selector: string): E {
  const found = root.querySelector<E>(selector);
  if (!found) throw new Error(`no ${selector}`);
  return found;
}

async function until(what: () => boolean, name: string): Promise<void> {
  for (let tries = 0; tries < 150; tries++) {
    if (what()) return;
    await settle(20);
  }
  throw new Error(`never ${name}`);
}

/** The book at pages 4 and 5 with the token tool on. */
async function opened(ms = 0, imageDraws: PageDraws = {}): Promise<ToolBook> {
  const next = await openToolBook({ mode: 'floating', width: 1100, height: 720, page: 3, cutter: drawnFigures(ms), imageDraws });
  book = next;
  act(() => element(next.host, `.asi-reader-tools [aria-label="${t('reader.tool.tokens')}"]`).click());
  await settle(250);
  return next;
}

/** The first page in view, and where a point of it (in points) is on the screen. */
const pageOf = (shown: ToolBook): HTMLElement => element(shown.host, '.asi-reader-page');
function onScreen(shown: ToolBook, x: number, y: number): { clientX: number; clientY: number } {
  const box = pageOf(shown).getBoundingClientRect();
  return { clientX: box.left + (x / PAGE.width) * box.width, clientY: box.top + (y / PAGE.height) * box.height };
}

function send(target: Element, type: string, at: { clientX: number; clientY: number }): void {
  act(() => {
    target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, pointerId: 1, ...at }));
  });
}

/** Draws the square as a hand does, from its middle to its side. */
function drawSquare(shown: ToolBook, [x0, y0, x1, y1]: Rect): void {
  const layer = element(pageOf(shown), '.asi-token-layer');
  const middle = (y0 + y1) / 2;
  send(layer, 'pointerdown', onScreen(shown, (x0 + x1) / 2, middle));
  send(layer, 'pointermove', onScreen(shown, x1, middle));
  send(layer, 'pointerup', onScreen(shown, x1, middle));
}

const cropNow = (shown: ToolBook): Crop => {
  const crop = shown.job.tokens?.store.getState().draft?.tokens[0]?.crop;
  if (!crop) throw new Error('no token');
  return crop;
};

const lifting = (shown: ToolBook): boolean => shown.host.querySelector('.asi-cut-lift') !== null;

/** What of the way into the list is on the screen: the figure under way, a page dimmed, a square hidden, a row that waits. */
function left(shown: ToolBook): string[] {
  const seen = (selector: string, visible: (style: CSSStyleDeclaration) => boolean): string[] => [...shown.host.querySelectorAll(selector)].filter((each) => visible(getComputedStyle(each))).map(() => selector);
  return [
    ...seen('.asi-cut-lift', () => true),
    ...seen('.asi-cut-dim', (style) => style.opacity !== '0'),
    ...seen('.asi-book-dim', (style) => style.opacity !== '0'),
    ...seen('.asi-book-square', (style) => style.opacity !== '1'),
    ...seen('.asi-token-cell canvas', (style) => style.opacity !== '1'),
  ];
}

const SQUARE: Rect = [120, 160, 300, 340];

/** Opens the first token and takes its figure up. */
function touchUp(shown: ToolBook): void {
  act(() => element(shown.host, '.asi-token-cell__open').click());
  act(() => [...shown.host.querySelectorAll<HTMLElement>('.asi-open-token button')].find((button) => button.textContent === t('cut.touchUp'))?.click());
}

describe('a figure cut out of a page', () => {
  it('shows its outline on its own edge while its row is pointed at', async () => {
    const shown = await opened();
    drawSquare(shown, SQUARE);
    await until(() => shown.host.querySelector('.asi-token-cell canvas[data-drawn]') !== null && !lifting(shown), 'in the list');
    act(() => void element(shown.host, '.asi-token-cell').dispatchEvent(new PointerEvent('pointerover', { bubbles: true })));
    await until(() => shown.host.querySelector('.asi-cut-taken__lines path') !== null, 'outlined');
    const line = element<SVGPathElement>(shown.host, '.asi-cut-taken__lines path:last-child');
    const { rect } = cropNow(shown);
    const side = rect[2] - rect[0];
    const middle = onScreen(shown, (rect[0] + rect[2]) / 2, (rect[1] + rect[3]) / 2);
    const radius = (side * DISC * pageOf(shown).getBoundingClientRect().width) / PAGE.width;
    const matrix = line.getScreenCTM();
    if (!matrix) throw new Error('no place');
    const length = line.getTotalLength();
    const off = Array.from({ length: 48 }, (_, at) => {
      const point = line.getPointAtLength((length * at) / 48).matrixTransform(matrix);
      return Math.abs(Math.hypot(point.x - middle.clientX, point.y - middle.clientY) - radius);
    });
    // In pixels on the screen.
    expect(Math.max(...off)).toBeLessThan(0.75);
  });

  it('leaves nothing behind once it is in the list, nor where it was put aside, and the next token comes too', async () => {
    const shown = await opened();
    drawSquare(shown, SQUARE);
    await until(() => lifting(shown), 'lifted');
    await until(() => !lifting(shown), 'landed');
    await settle(300);
    const landed = left(shown);
    const [id] = shown.job.tokens?.store.getState().draft?.tokens.map((token) => token.id) ?? [];
    act(() => shown.job.tokens?.book.edit({ type: 'removeToken', id: id ?? '' }));
    drawSquare(shown, SQUARE);
    await until(() => lifting(shown), 'lifted again');
    const again = shown.job.tokens?.store.getState().draft?.tokens.map((token) => token.id);
    // The page is turned while the figure stands on it.
    act(() => element(shown.host, `.asi-reader-bar [aria-label="${t('book.next')}"]`).click());
    await settle(500);
    expect([landed, again?.length, again?.includes(id ?? ''), left(shown)]).toEqual([[], 1, false, []]);
  });

  it('waits for nothing: a second square is drawn while the first is still looked for, and both come into the list', async () => {
    const shown = await opened(400);
    drawSquare(shown, SQUARE);
    await settle(60);
    drawSquare(shown, [320, 400, 460, 540]);
    const drawn = shown.job.tokens?.store.getState().draft?.tokens.length;
    await until(() => shown.host.querySelectorAll('.asi-token-cell canvas[data-drawn]').length === 2, 'both drawn');
    await until(() => !lifting(shown), 'landed');
    await settle(300);
    expect([drawn, left(shown)]).toEqual([2, []]);
  });
});

describe('a figure that stands on a page by itself', () => {
  /** A picture on the first page in view, stored see-through or not. */
  const picture = (masked: boolean): PageDraws => ({ 3: [{ bbox: SQUARE, visible: SQUARE, kind: 'image', ...(masked ? { masked: true as const } : {}) }], 4: [] });
  const point = (shown: ToolBook, x: number, y: number): void => act(() => {
    element(pageOf(shown), '.asi-token-layer').dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerType: 'mouse', pointerId: 1, ...onScreen(shown, x, y) }));
  });
  const lit = (shown: ToolBook): SVGPathElement | null => shown.host.querySelector('.asi-cut-standing__figure');

  it('shows its edge while the mouse rests on it, not beside it, and gone at once as it leaves; a click takes it', async () => {
    const shown = await opened(0, picture(true));
    point(shown, 20, 20);
    await settle(1200);
    // In its picture's corner, where the picture is clear.
    point(shown, 126, 166);
    await settle(200);
    const beside = lit(shown) !== null;
    point(shown, 210, 250);
    await until(() => lit(shown) !== null, 'shown');
    const box = lit(shown)?.getBoundingClientRect();
    const [left, right] = [onScreen(shown, 0, 0).clientX, onScreen(shown, 1, 0).clientX];
    const radius = (box?.width ?? 0) / (right - left) / 2;
    point(shown, 126, 166);
    const after = lit(shown) !== null;
    point(shown, 210, 250);
    const layer = element(pageOf(shown), '.asi-token-layer');
    send(layer, 'pointerdown', onScreen(shown, 210, 250));
    send(layer, 'pointerup', onScreen(shown, 210, 250));
    await until(() => shown.host.querySelector('.asi-token-cell canvas[data-drawn]') !== null, 'in the list');
    const { rect } = cropNow(shown);
    expect([beside, after]).toEqual([false, false]);
    // The cutter's disc is 0.3 of the square's side: the square around the whole picture, with its room.
    expect(Math.abs(radius - DISC * (rect[2] - rect[0]))).toBeLessThan(1.5);
    expect([(rect[0] + rect[2]) / 2, (rect[1] + rect[3]) / 2].map(Math.round)).toEqual([210, 250]);
  });

  it('is told of no scene in a frame, which only a click looks into', async () => {
    const shown = await opened(0, picture(false));
    point(shown, 20, 20);
    await settle(1200);
    point(shown, 210, 250);
    await settle(250);
    expect(lit(shown)).toBeNull();
  });
});

describe('a brush over a figure', () => {
  /** How much of the figure's canvas is painted at a point of the page, 0 to 255. */
  function paintedAt(shown: ToolBook, x: number, y: number): number {
    const canvas = element<HTMLCanvasElement>(shown.host, '.asi-cut-touch__figure');
    const box = canvas.getBoundingClientRect();
    const at = onScreen(shown, x, y);
    const context = canvas.getContext('2d');
    return context?.getImageData(Math.round(((at.clientX - box.left) / box.width) * canvas.width), Math.round(((at.clientY - box.top) / box.height) * canvas.height), 1, 1).data[3] ?? -1;
  }

  /** Takes the figure up, and waits until the pages have gone up to it and stand still, its picture painted. */
  async function open(shown: ToolBook): Promise<void> {
    const start = pageOf(shown).getBoundingClientRect().width;
    touchUp(shown);
    let before = '';
    await until(() => {
      const { left, top, width } = pageOf(shown).getBoundingClientRect();
      const now = [left, top, width].join();
      const still = now === before && width > start * 1.05;
      before = now;
      return still && shown.host.querySelector('.asi-cut-touch__ghost') !== null && paintedAt(shown, 210, 250) > 250;
    }, 'open');
  }

  it('paints where it is drawn and keeps the stroke there, as the pages were and zoomed in', async () => {
    const shown = await opened();
    drawSquare(shown, SQUARE);
    await until(() => shown.host.querySelector('.asi-token-cell canvas[data-drawn]') !== null && !lifting(shown), 'in the list');
    touchUp(shown);
    await settle(600);
    const layer = (): Element => element(shown.host, '.asi-cut-touch');
    const widths: number[] = [];
    const found: { live: number[]; points: number; radius: number }[] = [];
    // A stroke to the right above the disc; then, the view zoomed further, another below it.
    for (const y of [180, 322]) {
      const box = pageOf(shown).getBoundingClientRect();
      widths.push(box.width);
      const before = paintedAt(shown, 210, y);
      send(layer(), 'pointerdown', onScreen(shown, 190, y));
      send(layer(), 'pointermove', onScreen(shown, 230, y));
      const live = [before, paintedAt(shown, 190, y), paintedAt(shown, 210, y), paintedAt(shown, 230, y)];
      send(layer(), 'pointerup', onScreen(shown, 230, y));
      await settle(150);
      const mark = cropNow(shown).cut?.marks?.at(-1);
      const off = (mark?.points ?? []).map((value, at) => Math.abs(value - [190, y, 230, y][at]!));
      const inScreen = ((mark?.radius ?? 0) * 2 * box.width) / PAGE.width;
      found.push({ live: [...live, paintedAt(shown, 210, y)], points: Math.max(...off), radius: inScreen });
      act(() => element(shown.host, `.asi-reader-bar [aria-label="${t('book.zoomIn')}"]`).click());
      await settle(500);
    }
    expect(widths[1]! / widths[0]!).toBeGreaterThan(1.1);
    for (const { live, points, radius } of found) {
      expect(live).toEqual([0, 255, 255, 255, 255]);
      expect(points).toBeLessThan(0.15);
      // As wide on the screen at either zoom.
      expect(Math.abs(radius - 36)).toBeLessThan(0.8);
    }
  });

  it('gives way to a second finger, which takes the stroke back and pans and zooms the pages', async () => {
    const shown = await opened();
    drawSquare(shown, SQUARE);
    await until(() => shown.host.querySelector('.asi-token-cell canvas[data-drawn]') !== null && !lifting(shown), 'in the list');
    touchUp(shown);
    await settle(1100);
    const layer = element(shown.host, '.asi-cut-touch');
    const finger = (type: string, pointerId: number, x: number, y: number): void => act(() => {
      layer.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, pointerType: 'touch', pointerId, clientX: x, clientY: y }));
    });
    const before = pageOf(shown).getBoundingClientRect().width;
    finger('pointerdown', 1, 500, 400);
    finger('pointermove', 1, 510, 400);
    finger('pointerdown', 2, 600, 400);
    for (let step = 1; step <= 5; step++) {
      finger('pointermove', 1, 510 - step * 3, 400);
      finger('pointermove', 2, 600 + step * 3, 400);
    }
    finger('pointerup', 2, 615, 400);
    // The finger left draws nothing until it has gone too.
    finger('pointermove', 1, 400, 300);
    finger('pointerup', 1, 400, 300);
    await settle(700);
    const spread = pageOf(shown).getBoundingClientRect().width / before;
    expect(cropNow(shown).cut).toEqual({});
    // The fingers went from 90 to 120 pixels apart.
    expect(Math.abs(spread - 120 / 90)).toBeLessThan(0.05);
  });

  it('leaves what it erases to fade: seen through while the stroke is drawn, and gone after', async () => {
    const shown = await opened();
    drawSquare(shown, SQUARE);
    await until(() => shown.host.querySelector('.asi-token-cell canvas[data-drawn]') !== null && !lifting(shown), 'in the list');
    await open(shown);
    act(() => element(shown.host, '.asi-cut-bar [role="radio"]:last-of-type').click());
    const layer = element(shown.host, '.asi-cut-touch');
    const ghost = element<HTMLCanvasElement>(shown.host, '.asi-cut-touch__ghost');
    const seen = (): number => Number(getComputedStyle(ghost).opacity);
    send(layer, 'pointerdown', onScreen(shown, 195, 250));
    send(layer, 'pointermove', onScreen(shown, 225, 250));
    const [erased, during] = [paintedAt(shown, 210, 250), seen()];
    send(layer, 'pointerup', onScreen(shown, 225, 250));
    await until(() => seen() === 0 && paintedAt(shown, 210, 250) === 0, 'faded');
    expect([erased, during > 0.2 && during < 0.4, seen(), paintedAt(shown, 210, 250), paintedAt(shown, 210, 215)]).toEqual([0, true, 0, 0, 255]);
  });
});
