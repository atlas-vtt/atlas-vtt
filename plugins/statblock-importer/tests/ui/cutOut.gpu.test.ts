import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { act } from 'react';
import '../../styles/importer.scss';
import type { Rect } from '../../src/geometry/rect';
import { t } from '../../src/i18n';
import type { Crop } from '../../src/scanJob/book/bookDraft';
import { DISC, drawnFigures } from '../support/drawnFigure';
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
async function opened(ms = 0): Promise<ToolBook> {
  const next = await openToolBook({ mode: 'floating', width: 1100, height: 720, page: 3, cutter: drawnFigures(ms) });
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

function drawSquare(shown: ToolBook, [x0, y0, x1, y1]: Rect): void {
  const layer = element(pageOf(shown), '.asi-token-layer');
  send(layer, 'pointerdown', onScreen(shown, x0, y0));
  send(layer, 'pointermove', onScreen(shown, x1, y1));
  send(layer, 'pointerup', onScreen(shown, x1, y1));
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
    ...seen('.asi-token-row canvas', (style) => style.opacity !== '1'),
  ];
}

const SQUARE: Rect = [120, 160, 300, 340];

describe('a figure cut out of a page', () => {
  it('shows its outline on its own edge while its row is pointed at', async () => {
    const shown = await opened();
    drawSquare(shown, SQUARE);
    await until(() => shown.host.querySelector('.asi-token-row canvas[data-drawn]') !== null && !lifting(shown), 'in the list');
    act(() => void element(shown.host, '.asi-token-row').dispatchEvent(new PointerEvent('pointerover', { bubbles: true })));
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

  it('leaves nothing behind once it is in the list, nor where it was put aside, and the next token of the same id comes too', async () => {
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
    expect([landed, again, left(shown)]).toEqual([[], [id], []]);
  });

  it('waits for nothing: a second square is drawn while the first is still looked for, and both come into the list', async () => {
    const shown = await opened(400);
    drawSquare(shown, SQUARE);
    await settle(60);
    drawSquare(shown, [320, 400, 460, 540]);
    const drawn = shown.job.tokens?.store.getState().draft?.tokens.length;
    await until(() => shown.host.querySelectorAll('.asi-token-row canvas[data-drawn]').length === 2, 'both drawn');
    await until(() => !lifting(shown), 'landed');
    await settle(300);
    expect([drawn, left(shown)]).toEqual([2, []]);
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

  it('paints where it is drawn and keeps the stroke there, as the pages were and zoomed in', async () => {
    const shown = await opened();
    drawSquare(shown, SQUARE);
    await until(() => shown.host.querySelector('.asi-token-row canvas[data-drawn]') !== null && !lifting(shown), 'in the list');
    act(() => element(shown.host, `.asi-token-row__figure button:last-of-type`).click());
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
    await until(() => shown.host.querySelector('.asi-token-row canvas[data-drawn]') !== null && !lifting(shown), 'in the list');
    act(() => element(shown.host, `.asi-token-row__figure button:last-of-type`).click());
    await settle(600);
    const layer = element(shown.host, '.asi-cut-touch');
    const finger = (type: string, pointerId: number, x: number, y: number): void => act(() => {
      layer.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, pointerType: 'touch', pointerId, clientX: x, clientY: y }));
    });
    const before = pageOf(shown).getBoundingClientRect().width;
    finger('pointerdown', 1, 500, 400);
    finger('pointermove', 1, 510, 400);
    finger('pointerdown', 2, 600, 400);
    for (let step = 1; step <= 5; step++) {
      finger('pointermove', 1, 510 - step * 8, 400);
      finger('pointermove', 2, 600 + step * 8, 400);
    }
    finger('pointerup', 2, 640, 400);
    // The finger left draws nothing until it has gone too.
    finger('pointermove', 1, 400, 300);
    finger('pointerup', 1, 400, 300);
    await settle(700);
    const spread = pageOf(shown).getBoundingClientRect().width / before;
    expect([cropNow(shown).cut, spread > 1.5 && spread < 2.4]).toEqual([{}, true]);
  });
});
