import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import '../../styles/importer.scss';
import { box, COMPACT_PX, panel, THEME, type Box, type Parts, type Shape } from '../support/bookOnlyPanel';

/**
 * A book in a floating panel on the Read tab, laid out by the importer's stylesheet at three panel sizes with the side
 * panel open and closed. In the standard view the top row, the Read tab's bar and the side panel keep their room and
 * the pages fit the rest; at rest the bars fade out and their room stays empty. In book only (`data-book-only`, which
 * the shell sets) the pages have the whole panel, cut with their own corners once zoomed past it, and the bars and the
 * side panel lie over them: there while they show, gone at rest, where a press lands on the page.
 */

const SIZES = [[640, 480], [1000, 700], [1400, 900]] as const;
/** A page zoomed far past every panel here, so a press anywhere over the spread finds it. */
const ZOOMED = { width: 3000, height: 3000 };

/** Sizes the pages: zoomed past the panel, or one page fitted to the spread's room as `SpreadView` fits it. */
function sizePages(parts: Parts, fit: boolean): void {
  const [width, height] = fit ? fitted(parts.spread) : [ZOOMED.width, ZOOMED.height];
  for (const each of parts.pages.querySelectorAll<HTMLElement>('.asi-book-slot, .asi-book-page')) Object.assign(each.style, { width: `${width}px`, height: `${height}px` });
  Object.assign(parts.pages.style, { width: `${width}px`, height: `${height}px` });
}

/** A page of 600 by 800 points at the size that fits `view`. */
function fitted(view: HTMLElement): [number, number] {
  const scale = Math.min(view.clientWidth / 600, view.clientHeight / 800);
  return [600 * scale, 800 * scale];
}

const inset = ([left, top, right, bottom]: Box, by: number): Box => [left + by, top + by, right - by, bottom - by];

/** What a press at the middle of `element`'s box lands on. */
function pressedAt(element: HTMLElement): Element | null {
  const { left, top, width, height } = element.getBoundingClientRect();
  return document.elementFromPoint(left + width / 2, top + height / 2);
}

const opacity = (element: HTMLElement): string => getComputedStyle(element).opacity;

beforeAll(async () => {
  await page.viewport(1500, 1000);
  document.body.style.cssText = THEME;
});

afterEach(() => {
  document.body.replaceChildren();
});

const shapes = (bookOnly: boolean): Shape[] => SIZES.flatMap(([width, height]) => [true, false].flatMap((side) => [false, true].map((idle) => ({ width, height, side, bookOnly, idle }))));
const named = ({ width, height, side, idle }: Shape): string => `${width} by ${height}, its side panel ${side ? 'open' : 'closed'}, ${idle ? 'at rest' : 'with the pointer over it'}`;

describe('a floating book on the Read tab in the standard view', () => {
  for (const shape of shapes(false)) {
    it(`keeps the bars' rows above the pages, and the side panel beside both its whole height, ${named(shape)}`, () => {
      const parts = panel(shape);
      sizePages(parts, false);
      const [host, header, bar, area] = [box(parts.host), box(parts.header), box(parts.bar), box(parts.area)];
      const compact = shape.width < COMPACT_PX;
      const said = JSON.stringify({ host, header, bar, area, side: parts.side && box(parts.side), spread: box(parts.spread) });
      // The side panel docked beside the pages runs the panel's whole height, and the bars stand beside it.
      const besideSide = parts.side && !compact ? host[0] + 264 : host[0];
      expect([header[0], header[1], header[2]], said).toEqual([besideSide, host[1], host[2]]);
      expect([bar[0], bar[1], bar[2]], said).toEqual([besideSide, header[3], host[2]]);
      expect(header[3] - header[1], said).toBeGreaterThan(20);
      expect(bar[3] - bar[1], said).toBeGreaterThan(20);
      expect(area, said).toEqual([besideSide, bar[3], host[2], host[3]]);
      expect(box(parts.spread), said).toEqual(inset(area, 4));
      if (parts.side) {
        const side = box(parts.side);
        expect(side, said).toEqual(compact ? [host[0] + 8, bar[3] + 8, side[2], host[3] - 8] : [host[0], host[1], host[0] + 264, host[3]]);
      }
      const chrome = [parts.header, parts.bar, ...(parts.side ? [parts.side] : [])];
      expect(chrome.map(opacity), said).toEqual(chrome.map(() => (shape.idle ? '0' : '1')));
      // At rest a press where a bar stood finds its empty room; where a compact panel's side panel stood, the page.
      for (const part of chrome) {
        const hit = pressedAt(part);
        const overPages = compact && part === parts.side;
        expect(shape.idle ? !part.contains(hit) && parts.pages.contains(hit) === overPages : part.contains(hit), `${part.className} ${said}`).toBe(true);
      }
    });
  }
});

describe('a floating book on the Read tab in book only', () => {
  for (const shape of shapes(true)) {
    it(`gives the pages the whole panel and lays the bars and the side panel over them, ${named(shape)}`, () => {
      const parts = panel(shape);
      sizePages(parts, false);
      const [host, header, bar] = [box(parts.host), box(parts.header), box(parts.bar)];
      const compact = shape.width < COMPACT_PX;
      const said = JSON.stringify({ host, header, bar, area: box(parts.area), side: parts.side && box(parts.side), spread: box(parts.spread) });
      expect([box(parts.spread), box(parts.area)], said).toEqual([host, host]);
      // At rest the pages have the panel's corners; with the bars shown the box is cut by one rounded edge instead.
      const shell = getComputedStyle(parts.host.querySelector('.asi-book-shell')!);
      expect([getComputedStyle(parts.spread).borderRadius, getComputedStyle(parts.page).borderRadius, shell.clipPath], said).toEqual(shape.idle ? ['15.5px', '15.5px', 'none'] : ['0px', '0px', 'inset(0px round 15.5px)']);
      expect([header[0], header[1], header[2]], said).toEqual([host[0], host[1], host[2]]);
      expect([bar[0], bar[1], bar[2]], said).toEqual([host[0], header[3], host[2]]);
      expect(header[3] - header[1], said).toBeGreaterThan(20);
      expect(bar[3] - bar[1], said).toBeGreaterThan(20);
      if (parts.side) {
        const side = box(parts.side);
        // A sheet over the pages at any width, inset from the panel's edges and the bars as a compact one is.
        expect(side, said).toEqual(compact ? [host[0] + 8, bar[3] + 8, side[2], host[3] - 8] : [host[0] + 8, bar[3] + 8, host[0] + 264 - 8, host[3] - 8]);
      }
      const chrome = [parts.header, parts.bar, ...(parts.side ? [parts.side] : [])];
      expect(chrome.map(opacity), said).toEqual(chrome.map(() => (shape.idle ? '0' : '1')));
      for (const part of chrome) {
        const hit = pressedAt(part);
        expect(shape.idle ? parts.page.contains(hit) : part.contains(hit), `${part.className} ${said}`).toBe(true);
      }
    });
  }

  for (const [width, height] of SIZES) {
    it(`fits a page to the whole height of a panel ${width} by ${height}, under the bars`, () => {
      const parts = panel({ width, height, side: false, bookOnly: true, idle: false });
      sizePages(parts, true);
      const [host, sheet] = [box(parts.host), box(parts.page)];
      expect([sheet[1], sheet[3]], JSON.stringify({ host, sheet })).toEqual([host[1], host[3]]);
    });
  }

  it('lays a popover on a page over the bars where it stands under them', () => {
    const parts = panel({ width: 1000, height: 700, side: true, bookOnly: true, idle: false }, true);
    sizePages(parts, false);
    const popover = parts.page.querySelector<HTMLElement>('.asi-reader-popover');
    if (!popover) throw new Error('no popover');
    expect(box(popover)[1]).toBeLessThan(box(parts.bar)[3]);
    expect(pressedAt(popover)).toBe(popover);
  });

  it('is seen with its bars and at rest (screenshots)', async () => {
    for (const idle of [false, true]) {
      const parts = panel({ width: 1000, height: 700, side: true, bookOnly: true, idle });
      sizePages(parts, true);
      await page.screenshot({ path: `__screenshots__/${idle ? 'book-only-rest' : 'book-only-shown'}.png` });
      document.body.replaceChildren();
    }
  });
});
