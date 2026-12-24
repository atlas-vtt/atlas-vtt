import React, { act, useMemo, useReducer, type Dispatch } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import '../../styles/importer.scss';
import type { BookSession } from '../../src/book/BookSession';
import { PanelProvider, type Panel } from '../../src/ui/panel/PanelContext';
import { PagesProvider } from '../../src/ui/read/PagesContext';
import type { PageViewAction } from '../../src/ui/read/pageView';
import { SpreadView } from '../../src/ui/read/SpreadView';
import { initialViewer, viewerReducer } from '../../src/ui/scan/book/viewerState';
import { box, panel, PAPER, THEME, type Parts } from '../support/bookOnlyPanel';

/**
 * The spread as `SpreadView` fits and zooms it, in a floating panel switched between the standard view and book only:
 * a page fitted to the room fits the room of the view it is in, and one zoomed in keeps its zoom and what stood in the
 * middle of the view as the room changes, and fits the whole panel again once zoomed to fit in book only.
 */

const PAGE = { width: 600, height: 800 };
const PANEL = { width: 1000, height: 700 };

let mounted: Root | null = null;

beforeAll(async () => {
  await page.viewport(1500, 1000);
  document.body.style.cssText = THEME;
  // Obsidian gives every element its window; the browser does not.
  Object.defineProperty(HTMLElement.prototype, 'win', { configurable: true, get(this: HTMLElement): Window | null { return this.ownerDocument.defaultView; } });
});

afterEach(() => {
  act(() => mounted?.unmount());
  mounted = null;
  document.body.replaceChildren();
});

/** A twelve-page book's session as the spread reads it: its pages' sizes, and pictures that never come. */
const session = {
  document: {
    info: { pageCount: 12 },
    pageSize: () => PAGE,
    pageImage: () => new Promise(() => undefined),
    cachedPageImage: () => null,
  },
} as unknown as BookSession;

/** The real spread at page 3, one page at a time, in the panel's spread; `zoom` changes its zoom as the bar does. */
function spreadIn(parts: Parts): { zoom: (zoom: number) => void } {
  let dispatch: Dispatch<PageViewAction> = () => undefined;
  function Spread(): React.JSX.Element {
    const [viewer, send] = useReducer(viewerReducer, undefined, () => initialViewer(2, 'single'));
    dispatch = send;
    const pages = useMemo(() => ({ viewer, dispatch: send }), [viewer]);
    return React.createElement(PagesProvider, {
      value: pages,
      children: React.createElement(SpreadView, {
        renderPage: (slot) => React.createElement('div', { className: 'asi-book-page', style: { width: slot.width, height: slot.height, background: PAPER.replace('background: ', '') } }),
      }),
    });
  }
  parts.area.replaceChildren();
  mounted = createRoot(parts.area);
  act(() => mounted?.render(React.createElement(PanelProvider, { value: { session } as unknown as Panel, children: React.createElement(Spread) })));
  return { zoom: (zoom) => act(() => dispatch({ type: 'zoom', zoom })) };
}

const sheet = (parts: Parts): HTMLElement => {
  const found = parts.area.querySelector<HTMLElement>('.asi-book-page');
  if (!found) throw new Error('no page');
  return found;
};

const shell = (parts: Parts): HTMLElement => {
  const found = parts.host.querySelector<HTMLElement>('.asi-book-shell');
  if (!found) throw new Error('no shell');
  return found;
};

/** Where the middle of the spread's view lies on the page, as shares of its width and height. */
function middleShare(parts: Parts): [number, number] {
  const view = parts.area.querySelector('.asi-book-spread')?.getBoundingClientRect();
  const on = sheet(parts).getBoundingClientRect();
  if (!view) throw new Error('no view');
  return [(view.left + view.width / 2 - on.left) / on.width, (view.top + view.height / 2 - on.top) / on.height];
}

/**
 * The page's height once the spread settles on it, its zoom's glide laid out and the scroll that ends the glide told:
 * a scroll told after the room changed is taken as the new room's (`useSpreadZoom`), which a reader's press never meets.
 */
const settlesAt = async (parts: Parts, height: number): Promise<void> => {
  const layer = parts.area.querySelector<HTMLElement>('.asi-book-spread__layer');
  await expect.poll(() => [Math.round(sheet(parts).getBoundingClientRect().height), layer?.style.transform], { timeout: 2000 }).toEqual([Math.round(height), '']);
  for (let frame = 0; frame < 2; frame++) await new Promise((done) => requestAnimationFrame(done));
};

describe('a page fitted and zoomed in a floating panel switched to book only and back', () => {
  it('fits the room of the view it is in, and the whole panel in book only', async () => {
    const parts = panel({ ...PANEL, side: true, bookOnly: false, idle: false });
    spreadIn(parts);
    const room = parts.area.querySelector<HTMLElement>('.asi-book-spread');
    if (!room) throw new Error('no view');
    await settlesAt(parts, room.clientHeight);
    shell(parts).setAttribute('data-book-only', '');
    await settlesAt(parts, PANEL.height);
    const [host, on] = [box(parts.host), box(sheet(parts))];
    expect([on[1], on[3]], JSON.stringify({ host, on })).toEqual([host[1], host[3]]);
  });

  it('keeps its zoom and the middle of the view as the mode is switched, and fits the whole panel again once zoomed to fit', async () => {
    const parts = panel({ ...PANEL, side: false, bookOnly: false, idle: false });
    const spread = spreadIn(parts);
    const room = parts.area.querySelector<HTMLElement>('.asi-book-spread');
    if (!room) throw new Error('no view');
    const fitted = room.clientHeight;
    await settlesAt(parts, fitted);
    spread.zoom(2);
    await settlesAt(parts, fitted * 2);
    const before = middleShare(parts);
    shell(parts).setAttribute('data-book-only', '');
    await settlesAt(parts, PANEL.height * 2);
    const after = middleShare(parts);
    expect(after.map((share, at) => Math.abs(share - (before[at] ?? 0))).every((moved) => moved < 0.01), JSON.stringify({ before, after })).toBe(true);
    shell(parts).removeAttribute('data-book-only');
    await settlesAt(parts, fitted * 2);
    shell(parts).setAttribute('data-book-only', '');
    spread.zoom(1);
    await settlesAt(parts, PANEL.height);
    const [host, on] = [box(parts.host), box(sheet(parts))];
    expect([on[1], on[3]], JSON.stringify({ host, on })).toEqual([host[1], host[3]]);
  });
});
