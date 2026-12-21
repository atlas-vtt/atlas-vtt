// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PagesProvider } from '../../src/ui/read/PagesContext';
import { SpreadView } from '../../src/ui/read/SpreadView';
import { usePageRender } from '../../src/ui/read/useScanRender';
import { initialViewer } from '../../src/ui/scan/book/viewerState';
import { PanelProvider } from '../../src/ui/panel/PanelContext';
import { panelOf } from '../support/panelStandIn';
import type { BookSession } from '../../src/book/BookSession';
import type { PageBitmap } from '../../src/worker/protocol';
import { sessionStandIn } from '../support/sessionStandIn';
import { declarations } from '../support/stylesheet';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

/** A page as a tab draws it: the render the spread asks for. */
function Page({ page, scale, base }: { page: number; scale: number; base: number }): React.JSX.Element {
  usePageRender(page, scale, base);
  return React.createElement('p', { className: 'page', 'data-page': page });
}

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1600);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(1000);
  // Obsidian's own: the window an element lies in.
  Object.defineProperty(HTMLElement.prototype, 'win', { configurable: true, get: () => window });
  vi.stubGlobal('ResizeObserver', class {
    observe(): void {}
    disconnect(): void {}
  });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(HTMLElement.prototype, 'win');
});

/** The spread of `job` open at `page`, with `focusKey` as the tab hands it. */
function renderSpread(job: BookSession, page: number, focusKey: string | null): void {
  const spread = React.createElement(SpreadView, { renderPage: (slot) => React.createElement(Page, slot), focusKey });
  const pages = React.createElement(PagesProvider, { value: { viewer: initialViewer(page), dispatch: () => undefined }, children: spread });
  act(() => root.render(React.createElement(PanelProvider, { value: panelOf(job), children: pages })));
}

/** The pages the spread open at `page` asks the job's worker to render, in the order it asks. */
function rendersOpenAt(page: number): { readonly asked: number[]; readonly sides: Record<string, string | undefined> } {
  const asked: number[] = [];
  const { session: job } = sessionStandIn({
    source: { kind: 'vault', path: 'Book.pdf' },
    document: {
      info: { pageCount: 40 },
      pageSize: () => ({ width: 600, height: 800 }),
      cachedPageImage: () => null,
      pageImage: (at: number): Promise<PageBitmap> => {
        asked.push(at);
        return new Promise<PageBitmap>(() => undefined);
      },
    },
  });
  renderSpread(job, page, null);
  const sides = Object.fromEntries([...host.querySelectorAll('.asi-book-slot')].map((slot) => [slot.getAttribute('data-side') ?? '', slot.querySelector('.page')?.getAttribute('data-page') ?? undefined]));
  return { asked, sides };
}

describe('a spread opened at a page', () => {
  it('renders the page turned to first, on the left or the right, then the other page, then the spreads beside it', () => {
    // Page 12 (index 11) stands on the left of its spread, page 13 (index 12) on the right.
    const left = rendersOpenAt(11);
    expect(left.sides).toEqual({ left: '11', right: '12' });
    expect(left.asked.slice(0, 2)).toEqual([11, 12]);
    const right = rendersOpenAt(12);
    expect(right.sides).toEqual({ left: '11', right: '12' });
    expect(right.asked.slice(0, 2)).toEqual([12, 11]);
    // Travel direction ahead (13, 14) comes before behind (9, 10).
    expect(right.asked.slice(2)).toEqual([13, 14, 9, 10]);
  });

  it('defers preloading while stepping rapidly through pages', () => {
    vi.useFakeTimers();
    const asked: number[] = [];
    const { session: job } = sessionStandIn({
      source: { kind: 'vault', path: 'Book.pdf' },
      document: {
        info: { pageCount: 40 },
        pageSize: () => ({ width: 600, height: 800 }),
        cachedPageImage: () => null,
        pageImage: (at: number): Promise<PageBitmap> => {
          asked.push(at);
          return new Promise<PageBitmap>(() => undefined);
        },
      },
    });
    const renderAt = (page: number, moved: 'jump' | 'step'): void => {
      const viewer = { ...initialViewer(page, 'single'), moved };
      const spread = React.createElement(SpreadView, { renderPage: (slot) => React.createElement(Page, slot), focusKey: null });
      const pages = React.createElement(PagesProvider, { value: { viewer, dispatch: () => undefined }, children: spread });
      act(() => root.render(React.createElement(PanelProvider, { value: panelOf(job), children: pages })));
    };
    renderAt(10, 'jump');
    renderAt(11, 'step');
    asked.length = 0;
    vi.advanceTimersByTime(50);
    renderAt(12, 'step');
    // Second rapid step within 50 ms defers preloading until stepping settles.
    expect(asked).toEqual([12]);
    vi.advanceTimersByTime(200);
    expect(asked).toEqual([12, 13, 11]);
    vi.useRealTimers();
  });

  it('keeps the right page on the right whatever order its slot comes in', () => {
    expect(declarations('.asi-importer .asi-book-slot[data-side=right]')).toContain('order: 1');
  });
});

describe('a spread a tab arms a tool on', () => {
  it('takes the focus from where the tool was picked each time the key changes, and leaves it alone otherwise', () => {
    const { session: job } = sessionStandIn({ document: { info: { pageCount: 4 }, pageSize: () => ({ width: 600, height: 800 }), cachedPageImage: () => null, pageImage: () => new Promise<PageBitmap>(() => undefined) } });
    const menu = document.body.appendChild(document.createElement('button'));
    const spread = (): Element | null => host.querySelector('.asi-book-spread');
    renderSpread(job, 0, null);
    menu.focus();
    expect(document.activeElement).toBe(menu);
    renderSpread(job, 0, 'box');
    expect(document.activeElement).toBe(spread());
    menu.focus();
    renderSpread(job, 0, 'box');
    expect(document.activeElement).toBe(menu);
    renderSpread(job, 0, 'art:statblock-1');
    expect(document.activeElement).toBe(spread());
    menu.remove();
  });
});
