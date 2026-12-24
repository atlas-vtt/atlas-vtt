// @vitest-environment jsdom
import React, { act, useReducer } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../support/obsidianDom';
import { COVER_OPEN, handCover } from '../../src/panels/flight/coverOpen';
import { PanelProvider } from '../../src/ui/panel/PanelContext';
import { PagesProvider } from '../../src/ui/read/PagesContext';
import { PageTurnProvider, type PageTurns } from '../../src/ui/read/PageTurnContext';
import type { TurnSounds } from '../../src/ui/read/pageTurnSound';
import { SpreadView } from '../../src/ui/read/SpreadView';
import { initialViewer, viewerReducer, type ViewerAction } from '../../src/ui/scan/book/viewerState';
import type { PageBitmap } from '../../src/worker/protocol';
import { panelOf } from '../support/panelStandIn';
import { sessionStandIn } from '../support/sessionStandIn';
import { memoryReader } from '../read/readerFixtures';
import { bookPdf } from '../scanJob/scanFixtures';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

const PAGES = 8;
const paper = (): PageBitmap => ({ width: 2, height: 2, bitmap: null, rgba: new Uint8ClampedArray(16).fill(240) });

/** What the page turns asked of the sounds, and the leaves the Web Animations stand-in was asked to move. */
let played: Window[];
let animations: { cancel: () => void; onfinish: (() => void) | null; cancelled: boolean }[];
let now: number;
let reduced: boolean;
let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
let send: (action: ViewerAction) => void;

/** What each sound was told of its turn: which way it goes, and how long its leaf takes (0 without a leaf). */
let told: { direction?: 1 | -1; durationMs?: number }[] = [];
const sounds: TurnSounds = { hold: () => () => undefined, play: (win, options) => void (played.push(win), told.push({ ...options })) };

beforeEach(() => {
  played = [];
  told = [];
  animations = [];
  now = 10_000;
  reduced = false;
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1600);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(1000);
  vi.spyOn(window.performance, 'now').mockImplementation(() => now);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  Object.defineProperty(HTMLElement.prototype, 'win', { configurable: true, get: () => window });
  // jsdom has no Web Animations and no media queries: these stand in for what the leaf and the turn ask of them.
  Object.defineProperty(HTMLElement.prototype, 'animate', {
    configurable: true,
    value: () => {
      const animation = { cancelled: false, onfinish: null, finished: new Promise(() => undefined), cancel: () => void (animation.cancelled = true) };
      animations.push(animation);
      return animation;
    },
  });
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: reduced && query.includes('reduce'), addEventListener: () => undefined, removeEventListener: () => undefined }));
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
  Reflect.deleteProperty(HTMLElement.prototype, 'animate');
});

/** A book open at `page`, its renders at hand where `cached` says, turning as `turns` say. */
function mount(page: number, turns: Partial<PageTurns> = {}, cached: (page: number) => boolean = () => true, layout: 'spread' | 'single' = 'spread'): void {
  const { session } = sessionStandIn({
    document: {
      info: { pageCount: PAGES },
      pageSize: () => ({ width: 600, height: 800 }),
      cachedPageImage: (at: number) => (cached(at) ? paper() : null),
      pageImage: () => new Promise<PageBitmap>(() => undefined),
    },
    reader: memoryReader(bookPdf('a'.repeat(64), 'Book.pdf', PAGES)),
  });
  function Book(): React.JSX.Element {
    const [viewer, dispatch] = useReducer(viewerReducer, undefined, () => initialViewer(page, layout));
    send = dispatch;
    const spread = React.createElement(SpreadView, { renderPage: () => React.createElement('div', { className: 'asi-book-page' }) });
    const turning = React.createElement(PageTurnProvider, { value: { animate: true, sounds, ...turns }, children: spread });
    return React.createElement(PagesProvider, { value: { viewer, dispatch }, children: turning });
  }
  act(() => root.render(React.createElement(PanelProvider, { value: panelOf(session), children: React.createElement(Book) })));
}

const dispatch = (action: ViewerAction, at = now + 1000): void => {
  now = at;
  act(() => send(action));
};
const step = (by: 1 | -1, at?: number): void => dispatch({ type: 'step', step: by, pageCount: PAGES }, at);
const leaves = (): number => host.querySelectorAll('.asi-page-turn__leaf').length;
const layer = (): HTMLElement => host.querySelector<HTMLElement>('.asi-page-turn') as HTMLElement;

describe('a turn page by page', () => {
  it('draws a leaf and sounds once', () => {
    mount(1);
    step(1);
    expect([leaves(), played.length]).toEqual([1, 1]);
    expect(layer().dataset.hides).toBe('left');
  });

  it('tells the sound which way the leaf goes and how long it takes, so its landing falls where the leaf lies down', () => {
    mount(1);
    step(1);
    step(-1);
    // The second turn comes at once after the first: a held key's, which draws no leaf.
    expect(told.slice(0, 1)).toEqual([{ direction: 1, durationMs: 540 }]);
  });

  it('takes the leaf away once it lies down', () => {
    mount(1);
    step(-1);
    act(() => animations.find((animation) => animation.onfinish)?.onfinish?.());
    expect([layer().childElementCount, layer().dataset.hides]).toEqual([0, undefined]);
  });

  it('turns with a leaf after the first page was paired with the second, the view in the same place', () => {
    mount(2);
    dispatch({ type: 'layout', layout: 'spread', firstPagePaired: true });
    step(1);
    expect([leaves(), played.length]).toEqual([1, 1]);
  });

  it('turns one page alone with a leaf too', () => {
    mount(2, {}, () => true, 'single');
    step(1);
    expect([leaves(), played.length]).toEqual([1, 1]);
  });
});

describe('a book\'s cover brought down on its pages', () => {
  const picture = (): HTMLImageElement => {
    const image = new Image();
    Object.defineProperties(image, { naturalWidth: { value: 600 }, naturalHeight: { value: 800 } });
    return image;
  };
  const cover = (): Parameters<typeof handCover>[1] => ({ picture: picture(), from: { x: 0, y: 0, width: 600, height: 800 }, settleMs: 80, startTime: null });
  // jsdom has no offscreen canvas: this stands in for the one the cover is cut on.
  beforeEach(() => {
    vi.stubGlobal('OffscreenCanvas', class {
      constructor(readonly width: number, readonly height: number) {}
      getContext(): object {
        return { drawImage: () => undefined };
      }
      transferToImageBitmap(): object {
        return { width: this.width, height: this.height, close: () => undefined };
      }
    });
  });

  it('turns open onto two pages as the one leaf, silently, its left page shown once it lies there', () => {
    mount(1);
    expect(handCover(host, cover())).toBe(true);
    expect([leaves(), played.length, layer().dataset.hides]).toEqual([1, 0, 'left']);
    step(1);
    expect(leaves()).toBe(1);
  });

  it('is not taken on a spread without a left page, nor on one page', () => {
    // Asked of the reader itself, past the flight's own look at the slots.
    const taken = (): boolean => !layer().dispatchEvent(new CustomEvent(COVER_OPEN, { cancelable: true, detail: cover() }));
    mount(0);
    expect([handCover(host, cover()), taken(), leaves()]).toEqual([false, false, 0]);
    act(() => root.unmount());
    root = createRoot(host);
    mount(2, {}, () => true, 'single');
    expect([handCover(host, cover()), taken(), leaves()]).toEqual([false, false, 0]);
  });
});

describe('what turns without a leaf', () => {
  it('a jump, even to the next spread: no leaf and no sound', () => {
    mount(1);
    dispatch({ type: 'goto', page: 3, pageCount: PAGES });
    expect([leaves(), played.length]).toEqual([0, 0]);
  });

  it('a change of layout: no leaf and no sound', () => {
    mount(1);
    dispatch({ type: 'layout', layout: 'single', firstPagePaired: false });
    expect([leaves(), played.length]).toEqual([0, 0]);
  });

  it('the first page paired with the second right after a step, which moves the view one back: no leaf and no sound', () => {
    mount(0);
    step(1);
    dispatch({ type: 'layout', layout: 'spread', firstPagePaired: true });
    expect([leaves(), played.length]).toEqual([0, 1]);
  });

  it('a zoomed book: it sounds, and draws no leaf', () => {
    mount(1);
    dispatch({ type: 'zoom', zoom: 2 });
    step(-1);
    expect([leaves(), played.length]).toEqual([0, 1]);
    expect(told).toEqual([{ direction: -1, durationMs: 0 }]);
  });

  it('reduced motion: it sounds, and draws no leaf', () => {
    reduced = true;
    mount(1);
    step(1);
    expect([leaves(), played.length]).toEqual([0, 1]);
  });

  it('the animation switched off: it sounds, and draws no leaf; the sound switched off: a leaf, silently', () => {
    mount(1, { animate: false });
    step(1);
    expect([leaves(), played.length]).toEqual([0, 1]);
    act(() => root.unmount());
    root = createRoot(host);
    mount(1, { sounds: null });
    step(1);
    expect([leaves(), played.length]).toEqual([1, 1]);
  });

  it('a page whose render is not at hand: it sounds, and draws no leaf', () => {
    mount(1, {}, (page) => page !== 3);
    step(1);
    expect([leaves(), played.length]).toEqual([0, 1]);
  });
});

describe('turns one after another', () => {
  it('a held key: the first turn draws its leaf, those right after it end it and draw none', () => {
    mount(1);
    step(1, 20_000);
    expect(leaves()).toBe(1);
    step(1, 20_040);
    expect([leaves(), layer().childElementCount, animations.every((animation) => animation.cancelled)]).toEqual([0, 0, true]);
    step(1, 20_080);
    expect(leaves()).toBe(0);
  });

  it('a turn while a leaf turns ends that leaf and draws its own', () => {
    mount(1);
    step(1, 20_000);
    const first = [...animations];
    step(1, 20_300);
    expect([leaves(), first.every((animation) => animation.cancelled)]).toEqual([1, true]);
  });

  it('sounds at most once in 120 ms', () => {
    mount(1);
    step(1, 20_000);
    step(1, 20_100);
    step(-1, 20_200);
    expect(played.length).toBe(2);
  });
});

describe('a leaf left behind', () => {
  it('none once the spread goes while a leaf turns', () => {
    mount(1);
    step(1);
    const turning = layer();
    act(() => root.unmount());
    root = createRoot(host);
    expect([turning.childElementCount, animations.every((animation) => animation.cancelled)]).toEqual([0, true]);
  });

  it('none once a jump or a zoom comes while a leaf turns', () => {
    mount(1);
    step(1);
    dispatch({ type: 'goto', page: 6, pageCount: PAGES });
    expect([layer().childElementCount, layer().dataset.hides]).toEqual([0, undefined]);
    step(-1);
    expect(leaves()).toBe(1);
    dispatch({ type: 'zoom', zoom: 1.5 });
    expect(layer().childElementCount).toBe(0);
  });
});
