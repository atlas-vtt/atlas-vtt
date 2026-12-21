// @vitest-environment jsdom
import React, { act, useMemo, useReducer } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../src/i18n';
import { ImporterSettings } from '../../src/plugin/importerSettings';
import { PlaceInbox } from '../../src/read/placeInbox';
import { PageTexts } from '../../src/read/pageTexts';
import { draftOf } from '../../src/scanJob/book/bookDraft';
import type { OutlineEntry } from '../../src/source/pdfTypes';
import { dragHandleAt } from '../../src/panels/panelPointer';
import { PanelProvider } from '../../src/ui/panel/PanelContext';
import { PagesProvider } from '../../src/ui/read/PagesContext';
import { ReaderView } from '../../src/ui/read/ReaderView';
import { clampSideWidth, maxSideWidth, SIDE_WIDTH, SIDE_WIDTH_PROPERTY } from '../../src/ui/read/sideWidth';
import { listenScanKeys, ScanKeys } from '../../src/ui/read/scanKeys';
import { initialViewer, viewerReducer } from '../../src/ui/scan/book/viewerState';
import { bookPdf } from '../scanJob/scanFixtures';
import { panelOf } from '../support/panelStandIn';
import { sessionStandIn } from '../support/sessionStandIn';
import { memoryReader } from './readerFixtures';

vi.mock('../../src/ui/read/SpreadView', () => ({
  SpreadView: (): React.JSX.Element => React.createElement('div', { className: 'asi-book-spread', tabIndex: -1 }),
}));

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

const OUTLINE: readonly OutlineEntry[] = [
  { title: 'Chapter One', page: 1, top: null, children: [] },
  { title: 'Chapter Two', page: 5, top: null, children: [] },
];

const CAPTURE = ['setPointerCapture', 'hasPointerCapture', 'releasePointerCapture'] as const;

let root: Root | null = null;
let roomWidth = 1100;
let resizeCallbacks: ((entries: ResizeObserverEntry[]) => void)[] = [];

class ResizeObserverStub {
  constructor(private readonly callback: (entries: ResizeObserverEntry[]) => void) {
    resizeCallbacks.push(callback);
  }
  observe(): void {}
  disconnect(): void {
    resizeCallbacks = resizeCallbacks.filter((cb) => cb !== this.callback);
  }
}

beforeEach(() => {
  roomWidth = 1100;
  resizeCallbacks = [];
  let captured = false;
  Object.assign(HTMLElement.prototype, {
    setPointerCapture: () => void (captured = true),
    hasPointerCapture: () => captured,
    releasePointerCapture: () => void (captured = false),
  });
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => roomWidth);
  Reflect.set(window, 'ResizeObserver', ResizeObserverStub);
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.replaceChildren();
  vi.restoreAllMocks();
  for (const name of CAPTURE) Reflect.deleteProperty(HTMLElement.prototype, name);
  Reflect.deleteProperty(window, 'ResizeObserver');
});

function pointer(target: Element, type: string, clientX: number): MouseEvent {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX, button: 0 });
  Object.defineProperty(event, 'pointerId', { value: 1 });
  act(() => {
    target.dispatchEvent(event);
  });
  return event;
}

function Read({ compact, zen, onPanelDown, onPanelDblClick }: { compact: boolean; zen: boolean; onPanelDown?: () => void; onPanelDblClick?: () => void }): React.JSX.Element {
  const [viewer, dispatch] = useReducer(viewerReducer, undefined, () => initialViewer(0));
  const value = useMemo(() => ({ viewer, dispatch }), [viewer]);
  const inbox = useMemo(() => new PlaceInbox(), []);
  return React.createElement(PagesProvider, {
    value,
    children: React.createElement(
      'div',
      { className: 'asi-book-shell', onPointerDown: onPanelDown, onDoubleClick: onPanelDblClick },
      React.createElement(ReaderView, { inbox, compact, floating: true, zen, statblocks: [] }),
    ),
  });
}

async function mounted({ initialWidth = SIDE_WIDTH.default, compact = false, zen = false }: { initialWidth?: number; compact?: boolean; zen?: boolean } = {}): Promise<{
  readonly host: HTMLElement;
  readonly settings: ImporterSettings;
  readonly saved: unknown[];
  readonly keys: ScanKeys;
  readonly panelDown: ReturnType<typeof vi.fn>;
  readonly panelDblClick: ReturnType<typeof vi.fn>;
  readonly remount: () => void;
}> {
  const saved: unknown[] = [];
  const settings = new ImporterSettings({ loadData: () => Promise.resolve({ sideWidth: initialWidth }), saveData: async (data) => void saved.push(data) });
  await settings.load();
  const draft = draftOf(bookPdf('f00d', 'Book.pdf', 20), [], { templateId: null, createMode: 'new', folder: 'Book' });
  const job = sessionStandIn({
    reader: memoryReader(draft.pdf),
    document: { info: { outline: OUTLINE, pageCount: 20 }, pageSize: () => ({ width: 600, height: 800 }) },
    texts: new PageTexts(() => Promise.resolve([])),
  }, { state: { draft } }).session;
  const keys = new ScanKeys();
  const panelDown = vi.fn();
  const panelDblClick = vi.fn();
  const host = document.body.appendChild(document.createElement('div'));
  const render = (): void => {
    root = createRoot(host);
    act(() => root?.render(React.createElement(PanelProvider, { value: panelOf(job, { settings, keys }), children: React.createElement(Read, { compact, zen, onPanelDown: panelDown, onPanelDblClick: panelDblClick }) })));
  };
  render();
  return {
    host,
    settings,
    saved,
    keys,
    panelDown,
    panelDblClick,
    remount: () => {
      act(() => root?.unmount());
      render();
    },
  };
}

const shell = (host: HTMLElement): HTMLElement => host.querySelector<HTMLElement>('.asi-book-shell') as HTMLElement;
const handle = (host: HTMLElement): HTMLElement => host.querySelector<HTMLElement>('.asi-reader-side__resize') as HTMLElement;
const shownWidth = (host: HTMLElement): string => shell(host).style.getPropertyValue(SIDE_WIDTH_PROPERTY);

describe('clamping the reader sidebar width', () => {
  it('bounds width between min, absolute max, and available reader space in docked and overlay modes', () => {
    expect(maxSideWidth(1100, false)).toBe(SIDE_WIDTH.max);
    expect(maxSideWidth(600, false)).toBe(360);
    expect(maxSideWidth(900, false, true)).toBe(396);
    expect(maxSideWidth(420, false)).toBe(SIDE_WIDTH.min);
    expect(maxSideWidth(420, true)).toBe(388);
    expect(clampSideWidth(100, 1100, false)).toBe(SIDE_WIDTH.min);
    expect(clampSideWidth(700, 1100, false)).toBe(SIDE_WIDTH.max);
    expect(clampSideWidth(450, 600, false)).toBe(360);
  });
});

describe('the reader sidebar resize handle', () => {
  it('widens and narrows on drag, commits on release, reverts on cancel, and resets on double-click', async () => {
    const { host, settings, saved, panelDown, panelDblClick } = await mounted();
    expect(shownWidth(host)).toBe(`${SIDE_WIDTH.default}px`);
    expect(dragHandleAt(handle(host), host)).toBeNull();

    pointer(handle(host), 'pointerdown', 264);
    expect([panelDown.mock.calls.length, handle(host).hasAttribute('data-dragging'), handle(host).hasAttribute('data-atlas-panel-hold')]).toEqual([0, true, true]);
    pointer(handle(host), 'pointermove', 400);
    expect([shownWidth(host), handle(host).getAttribute('aria-valuenow'), saved.length]).toEqual(['400px', '400', 0]);
    pointer(handle(host), 'pointerup', 400);
    expect([shownWidth(host), settings.getSnapshot().sideWidth, saved.length, handle(host).hasAttribute('data-dragging')]).toEqual(['400px', 400, 1, false]);

    // Drag cancel reverts visual width without saving.
    pointer(handle(host), 'pointerdown', 400);
    pointer(handle(host), 'pointermove', 480);
    expect(shownWidth(host)).toBe('480px');
    pointer(handle(host), 'pointercancel', 480);
    expect([shownWidth(host), settings.getSnapshot().sideWidth, saved.length]).toEqual(['400px', 400, 1]);

    // Double-click resets to default without bubbling to the panel.
    act(() => {
      handle(host).dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, button: 0 }));
    });
    expect([shownWidth(host), settings.getSnapshot().sideWidth, panelDblClick.mock.calls.length]).toEqual([`${SIDE_WIDTH.default}px`, SIDE_WIDTH.default, 0]);
  });

  it('adjusts width with ArrowLeft, ArrowRight, Home, and End without turning pages', async () => {
    const { host, settings, keys } = await mounted();
    const turned = vi.fn();
    keys.use(turned);
    const unlisten = listenScanKeys(host, keys);
    const key = (k: string): void => {
      act(() => {
        handle(host).dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
      });
    };
    key('ArrowRight');
    expect([shownWidth(host), settings.getSnapshot().sideWidth]).toEqual([`${SIDE_WIDTH.default + SIDE_WIDTH.step}px`, SIDE_WIDTH.default + SIDE_WIDTH.step]);
    key('ArrowLeft');
    expect(shownWidth(host)).toBe(`${SIDE_WIDTH.default}px`);
    key('End');
    expect(shownWidth(host)).toBe(`${SIDE_WIDTH.max}px`);
    key('Home');
    expect(shownWidth(host)).toBe(`${SIDE_WIDTH.min}px`);
    expect(turned.mock.calls.length).toBe(0);
    unlisten();
  });

  it('re-clamps when the reader shrinks narrower, restores when widened back, and persists across remounts and tabs', async () => {
    const { host, remount } = await mounted({ initialWidth: 460 });
    expect(shownWidth(host)).toBe('460px');
    // Shrink panel to 600px: docked mode reserves 240px for pages -> 360px.
    roomWidth = 600;
    act(() => {
      for (const cb of resizeCallbacks) cb([]);
    });
    expect(shownWidth(host)).toBe('360px');
    // Grow panel back to 1100px: stored 460px returns.
    roomWidth = 1100;
    act(() => {
      for (const cb of resizeCallbacks) cb([]);
    });
    expect(shownWidth(host)).toBe('460px');

    // Switch to Bookmarks and Highlights: width and handle remain intact.
    for (const label of [t('reader.side.bookmarks'), t('reader.side.highlights')]) {
      const tab = [...host.querySelectorAll<HTMLElement>('.asi-reader-side__tabs button')].find((b) => b.textContent === label);
      act(() => tab?.click());
      expect([shownWidth(host), handle(host) !== null]).toEqual(['460px', true]);
    }

    // Remounting opens with the persisted width.
    remount();
    expect(shownWidth(host)).toBe('460px');
  });

  it('caches host.clientWidth on drag start and coalesces rapid pointer moves to one write per animation frame', async () => {
    const frames: FrameRequestCallback[] = [];
    const raf = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => frames.push(cb));
    const caf = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => undefined);
    const { host } = await mounted();
    const clientWidthSpy = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => roomWidth);
    const setPropertySpy = vi.spyOn(shell(host).style, 'setProperty');

    pointer(handle(host), 'pointerdown', 264);
    clientWidthSpy.mockClear();
    setPropertySpy.mockClear();

    // 10 rapid pointer moves within one display frame read clientWidth 0 times and coalesce writes to 1 leading + 1 rAF flush.
    for (let step = 1; step <= 10; step++) pointer(handle(host), 'pointermove', 264 + step * 10);
    expect([clientWidthSpy.mock.calls.length, frames.length, setPropertySpy.mock.calls.length, shownWidth(host)]).toEqual([0, 1, 1, '274px']);
    act(() => frames.shift()!(16));
    expect([setPropertySpy.mock.calls.length, shownWidth(host)]).toEqual([2, '364px']);

    pointer(handle(host), 'pointerup', 364);
    expect(clientWidthSpy).toHaveBeenCalledTimes(0);
    raf.mockRestore();
    caf.mockRestore();
  });
});
