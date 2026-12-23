// @vitest-environment jsdom
import React, { act, useMemo, useReducer } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../src/i18n';
import { PlaceInbox } from '../../src/read/placeInbox';
import { draftOf } from '../../src/scanJob/book/bookDraft';
import { PageTexts } from '../../src/read/pageTexts';
import type { ImporterSettings } from '../../src/plugin/importerSettings';
import { freshView, type KeptView } from '../../src/ui/panel/keptView';
import { PanelProvider } from '../../src/ui/panel/PanelContext';
import { THUMB_RESIZE_WAIT_MS, THUMB_WAIT_MS } from '../../src/ui/read/useThumbnail';
import { ReaderView } from '../../src/ui/read/ReaderView';
import { PagesProvider } from '../../src/ui/read/PagesContext';
import { initialViewer, viewerReducer } from '../../src/ui/scan/book/viewerState';
import type { PageBitmap } from '../../src/worker/protocol';
import { bookPdf } from '../scanJob/scanFixtures';
import { memoryReader } from './readerFixtures';
import { panelOf } from '../support/panelStandIn';
import { sessionStandIn } from '../support/sessionStandIn';

// The spread needs a laid out page; what counts here is the side panel's list of pages.
vi.mock('../../src/ui/read/SpreadView', () => ({
  SpreadView: (): React.JSX.Element => React.createElement('div', { className: 'spread' }),
}));

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

const PAGES = 400;

interface Asked {
  readonly page: number;
  readonly scale: number;
  readonly signal: AbortSignal;
  readonly draw: () => void;
  done: boolean;
}

let root: Root | null = null;
beforeEach(() => {
  vi.useFakeTimers();
  // jsdom scrolls nothing: a list brought to a row stands there, and says so after the turn, as a browser's does.
  Reflect.set(HTMLElement.prototype, 'scrollTo', function scrollTo(this: HTMLElement, place: ScrollToOptions) {
    this.scrollTop = place.top ?? 0;
    setTimeout(() => this.dispatchEvent(new Event('scroll')), 0);
  });
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.replaceChildren();
  Reflect.deleteProperty(HTMLElement.prototype, 'scrollTo');
  vi.useRealTimers();
});

function Read({ scanJob, page, paired }: { scanJob: Parameters<typeof panelOf>[0]; page: number; paired: boolean }): React.JSX.Element {
  const [viewer, dispatch] = useReducer(viewerReducer, undefined, () => initialViewer(page, 'spread', paired));
  const value = useMemo(() => ({ viewer, dispatch }), [viewer]);
  const inbox = useMemo(() => new PlaceInbox(), []);
  const view = React.createElement('output', { key: 'page', 'data-page': viewer.page });
  return React.createElement(PagesProvider, { value, children: [React.createElement(ReaderView, { key: 'read', inbox, compact: false, floating: false, statblocks: [] }), view] });
}

/** The Read tab of a 400-page book without an outline, at `page`; every tenth page lies on its side. */
function mounted(page = 0, kept: KeptView = freshView(), paired = false): { readonly host: HTMLElement; readonly asked: Asked[] } {
  const asked: Asked[] = [];
  const draft = draftOf(bookPdf('f00d', 'Book.pdf', PAGES), [], { templateId: null, createMode: 'new', folder: 'Book' });
  const scanJob = sessionStandIn({
    reader: memoryReader(draft.pdf),
    document: {
      info: { outline: [], pageCount: PAGES },
      pageSize: (at: number) => (at % 10 === 9 ? { width: 792, height: 612 } : { width: 612, height: 792 }),
      pageThumbnail: (at: number, scale: number, signal: AbortSignal) => new Promise<PageBitmap>((done) => {
        const entry: Asked = {
          page: at,
          scale,
          signal,
          done: false,
          draw: () => {
            entry.done = true;
            done({ width: 4, height: 4, bitmap: null, rgba: new Uint8ClampedArray(64).fill(255) });
          },
        };
        asked.push(entry);
      }),
    },
    texts: new PageTexts(() => Promise.resolve([])),
  }, { state: { draft } }).session;
  const panel = panelOf(scanJob, { settings: { setPageLayout: () => undefined } as unknown as ImporterSettings, kept });
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root?.render(React.createElement(PanelProvider, { value: panel, children: React.createElement(Read, { scanJob, page, paired }) })));
  return { host, asked };
}

const wait = (ms: number): void => act(() => {
  vi.advanceTimersByTime(ms);
});
const thumbs = (host: HTMLElement): HTMLElement[] => [...host.querySelectorAll<HTMLElement>('.asi-reader-side__thumb')];
const pagesOf = (host: HTMLElement): number[] => [...host.querySelectorAll<HTMLElement>('.asi-reader-side__thumb-item')].map((row) => Number(row.dataset.page));
const tab = (host: HTMLElement, name: 'contents' | 'bookmarks' | 'highlights'): HTMLElement | undefined => [...host.querySelectorAll<HTMLElement>('.asi-reader-side__tabs button')].find((button) => button.textContent === t(`reader.side.${name}`));
const live = (asked: readonly Asked[]): number[] => asked.filter((each) => !each.done && !each.signal.aborted).map((each) => each.page).sort((a, b) => a - b);

describe('the side panel\'s pages', () => {
  it('is the first list of a book without an outline, each page\'s number on its thumbnail, its shape kept', () => {
    const { host } = mounted();
    expect([...host.querySelectorAll('.asi-reader-side__tabs button')].map((button) => button.textContent)).toEqual([t('reader.side.contents'), t('reader.side.bookmarks'), t('reader.side.highlights')]);
    expect(host.querySelector('.asi-reader-side__filter')).toBeNull();
    const rows = [...host.querySelectorAll<HTMLElement>('.asi-reader-side__thumb-item')];
    expect(rows.map((row) => row.querySelector('.asi-reader-side__thumb-number')?.textContent).slice(0, 3)).toEqual(['1', '2', '3']);
    expect(thumbs(host)[0]?.getAttribute('aria-label')).toBe(t('book.pageLabel', { page: '1' }));
    // As tall as its page's shape at the list's width (224 pixels inside the plate's inset of 4 at each side).
    expect(rows[0]?.style.height).toBe('298px');
  });

  it('draws only the pages near view, after a moment, small, and stops those the list scrolls away from', async () => {
    const { host, asked } = mounted();
    expect(asked).toEqual([]);
    wait(THUMB_WAIT_MS);
    const first = pagesOf(host);
    expect(first.length).toBeLessThan(8);
    expect(live(asked)).toEqual(first);
    expect(Math.max(...asked.map((each) => each.scale))).toBeLessThanOrEqual(1);
    // Skeletons until a page is drawn, then the page.
    expect(host.querySelectorAll('.asi-reader-side__thumb-skeleton').length).toBe(first.length);
    await act(async () => asked[0]?.draw());
    expect(host.querySelectorAll('.asi-reader-side__thumb-page[data-drawn] canvas').length).toBe(1);
    const list = host.querySelector<HTMLElement>('.asi-reader-side__body');
    if (!list) throw new Error('no list');
    act(() => {
      list.scrollTop = 30_000;
      list.dispatchEvent(new Event('scroll'));
    });
    wait(THUMB_WAIT_MS);
    const later = pagesOf(host);
    expect(Math.min(...later)).toBeGreaterThan(80);
    expect(live(asked)).toEqual(later);
    expect(asked.length).toBeLessThan(16);
  });

  it('asks the worker nothing for a row a fling only passes over', () => {
    const { host, asked } = mounted();
    const list = host.querySelector<HTMLElement>('.asi-reader-side__body');
    if (!list) throw new Error('no list');
    for (let step = 1; step <= 20; step++) {
      act(() => {
        list.scrollTop = step * 1000;
        list.dispatchEvent(new Event('scroll'));
      });
      wait(16);
    }
    wait(THUMB_WAIT_MS);
    expect(asked.map((each) => each.page).sort((a, b) => a - b)).toEqual(pagesOf(host));
  });

  it('marks both pages of the spread in view, stands on them, and a press turns to its page', () => {
    const { host } = mounted(41);
    wait(0);
    const current = (): string[] => [...host.querySelectorAll('.asi-reader-side__thumb[aria-current="true"]')].map((button) => button.querySelector('.asi-reader-side__thumb-number')?.textContent ?? '');
    expect(current()).toEqual(['42', '43']);
    const target = thumbs(host).find((button) => button.querySelector('.asi-reader-side__thumb-number')?.textContent === '44');
    act(() => target?.click());
    expect(host.querySelector('output')?.dataset.page).toBe('43');
    expect(current()).toEqual(['44', '45']);
  });

  it('marks the pages of the spread in view where the first page has the second beside it', () => {
    const { host } = mounted(41, freshView(), true);
    wait(0);
    const current = (): string[] => [...host.querySelectorAll('.asi-reader-side__thumb[aria-current="true"]')].map((button) => button.querySelector('.asi-reader-side__thumb-number')?.textContent ?? '');
    expect(current()).toEqual(['41', '42']);
  });

  it('shows the pages whose number holds what is searched, a page on its side as low as its shape', () => {
    const { host } = mounted();
    const field = host.querySelector<HTMLInputElement>('.asi-reader-side__search-field');
    if (!field) throw new Error('no search');
    act(() => {
      Reflect.get(Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value') ?? {}, 'set')?.call(field, '399');
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(pagesOf(host)).toEqual([398]);
    act(() => {
      Reflect.get(Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value') ?? {}, 'set')?.call(field, '10');
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const first = host.querySelector<HTMLElement>('.asi-reader-side__thumb-item');
    expect([first?.dataset.page, first?.style.height]).toEqual(['9', `${173 + 8}px`]);
  });

  it('is the list the book\'s next view opens on, once picked', () => {
    const kept = freshView();
    const { host } = mounted(0, kept);
    act(() => tab(host, 'bookmarks')?.click());
    expect([kept.list, host.querySelector('.asi-reader-side__thumbs')]).toEqual(['bookmarks', null]);
    act(() => root?.unmount());
    root = null;
    const again = mounted(0, kept).host;
    expect([again.querySelector('.asi-reader-side__thumbs'), tab(again, 'bookmarks')?.classList.contains('asi-active')]).toEqual([null, true]);
  });

  it('keeps showing the drawn thumbnail without flashing a skeleton while resizing to a wider sidebar, then renders sharper once settled', async () => {
    let listWidth = 232;
    const observers: (() => void)[] = [];
    class ResizeObserverStub {
      constructor(private readonly callback: () => void) {
        observers.push(callback);
      }
      observe(): void {}
      disconnect(): void {}
    }
    Reflect.set(window, 'ResizeObserver', ResizeObserverStub);
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => listWidth);
    try {
      const { host, asked } = mounted();
      wait(THUMB_WAIT_MS);
      const firstCount = asked.length;
      expect(firstCount).toBeGreaterThan(0);
      await act(async () => {
        for (const req of asked) req.draw();
      });
      const initialHeight = host.querySelector<HTMLElement>('.asi-reader-side__thumb-item')?.style.height;
      expect(host.querySelectorAll('.asi-reader-side__thumb-page[data-drawn] canvas').length).toBeGreaterThanOrEqual(2);
      // Widen the list: rows grow immediately, existing canvases stay drawn (zero skeleton flash), and no worker render fires yet.
      listWidth = 420;
      act(() => {
        for (const cb of observers) cb();
      });
      const widerHeight = host.querySelector<HTMLElement>('.asi-reader-side__thumb-item')?.style.height;
      expect(Number.parseInt(widerHeight ?? '0', 10)).toBeGreaterThan(Number.parseInt(initialHeight ?? '0', 10));
      expect(host.querySelectorAll('.asi-reader-side__thumb-page[data-drawn] canvas').length).toBeGreaterThanOrEqual(2);
      expect(asked.length).toBe(firstCount);
      // After the resize debounce settles, sharper renders are requested at a higher scale.
      wait(THUMB_RESIZE_WAIT_MS);
      const sharper = asked.slice(firstCount);
      expect(sharper.length).toBeGreaterThan(0);
      expect(sharper[0]?.scale ?? 0).toBeGreaterThan(asked[0]?.scale ?? 0);
    } finally {
      vi.restoreAllMocks();
      Reflect.deleteProperty(window, 'ResizeObserver');
    }
  });

  it('holds off intermediate worker renders during continuous sidebar width drag until settled', async () => {
    let listWidth = 232;
    const observers: (() => void)[] = [];
    class ResizeObserverStub {
      constructor(private readonly callback: () => void) { observers.push(callback); }
      observe(): void {}
      disconnect(): void {}
    }
    Reflect.set(window, 'ResizeObserver', ResizeObserverStub);
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => listWidth);
    try {
      const { asked } = mounted();
      wait(THUMB_WAIT_MS);
      const settledInitial = asked.length;
      expect(settledInitial).toBeGreaterThan(0);
      await act(async () => { for (const req of asked) req.draw(); });

      // Simulate 5 frames of active sidebar dragging (32 ms apart, well inside THUMB_RESIZE_WAIT_MS): zero intermediate renders.
      for (const nextWidth of [280, 320, 360, 400, 440]) {
        listWidth = nextWidth;
        act(() => { for (const cb of observers) cb(); });
        wait(32);
      }
      expect(asked.length).toBe(settledInitial);

      // Once drag stops for THUMB_RESIZE_WAIT_MS, renders dispatch at the final width's scale only.
      wait(THUMB_RESIZE_WAIT_MS);
      expect(asked.length).toBeGreaterThan(settledInitial);
    } finally {
      vi.restoreAllMocks();
      Reflect.deleteProperty(window, 'ResizeObserver');
    }
  });

  it('dispatches initial thumbnails immediately on Retina displays and non-232px sidebars without triggering resize debounce', () => {
    const origDpr = Object.getOwnPropertyDescriptor(window, 'devicePixelRatio');
    Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: 2 });
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(340);
    try {
      const { asked } = mounted();
      // Should dispatch well before THUMB_RESIZE_WAIT_MS (140ms).
      wait(THUMB_WAIT_MS);
      expect(asked.length).toBeGreaterThan(0);
    } finally {
      vi.restoreAllMocks();
      if (origDpr) Object.defineProperty(window, 'devicePixelRatio', origDpr);
      else Reflect.deleteProperty(window, 'devicePixelRatio');
    }
  });
});
