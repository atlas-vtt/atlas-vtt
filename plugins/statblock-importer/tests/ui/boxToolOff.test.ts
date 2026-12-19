// @vitest-environment jsdom
import React, { act, useMemo, useReducer } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import type { ImporterSettings } from '../../src/plugin/importerSettings';
import { draftOf } from '../../src/scanJob/book/bookDraft';
import { PanelProvider } from '../../src/ui/panel/PanelContext';
import { PagesProvider } from '../../src/ui/read/PagesContext';
import { ScanKeys } from '../../src/ui/read/scanKeys';
import { ArtSources } from '../../src/ui/scan/book/artSources';
import { BookBar } from '../../src/ui/scan/book/BookBar';
import { BookViewProvider } from '../../src/ui/scan/book/BookContext';
import { PageView } from '../../src/ui/scan/book/PageView';
import { useDrawn } from '../../src/ui/scan/book/useDrawn';
import { initialViewer, viewerReducer } from '../../src/ui/scan/book/viewerState';
import { WordCache } from '../../src/ui/scan/book/wordCache';
import { bookPdf, fiveE } from '../scanJob/scanFixtures';
import { memoryReader } from '../read/readerFixtures';
import { panelOf } from '../support/panelStandIn';
import { sessionStandIn } from '../support/sessionStandIn';
import { unloadAfterTest } from '../support/unloadAfterTest';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

const PAGE = { width: 600, height: 800 };
const art = new ArtSources({ vaultSrc: () => null, cropPicture: () => new Promise(() => undefined) });

/** The bar over page 1 of a book taught by boxes, whose box tool draws for the real view. */
function open(): { host: HTMLElement; teacher: { box: ReturnType<typeof vi.fn>; addPart: ReturnType<typeof vi.fn> } } {
  const draft = draftOf(bookPdf('abc', 'Deep Dwellers.pdf', 4), [fiveE(2, 'Goblin')], { templateId: null, createMode: 'new', folder: 'B' });
  const teacher = { box: vi.fn(async () => undefined), addPart: vi.fn(async () => undefined), adjust: vi.fn(async () => undefined), resume: vi.fn(async () => undefined) };
  const { session } = sessionStandIn({
    document: { info: { pageCount: 4 }, pageSize: () => PAGE, cachedPageImage: () => null, pageImage: () => new Promise(() => undefined) },
    atlas: { subscribe: () => () => undefined, getSnapshot: () => null },
    reader: memoryReader(draft.pdf),
  }, { state: { step: 'book', draft }, extraction: { teacher, teaches: true, book: { edit: () => undefined } } });
  function Book(): React.JSX.Element {
    const [viewer, dispatch] = useReducer(viewerReducer, initialViewer(1, 'single'));
    const drawn = useDrawn(viewer.tool, dispatch);
    const view = useMemo(() => ({ viewer, dispatch, drawn, art, keys: new ScanKeys(), words: new WordCache(async () => []) }), [viewer, drawn]);
    const page = React.createElement(PageView, { page: 1, width: 300, height: 400, scale: 1, base: 1, onEmptyPress: () => undefined });
    const bar = React.createElement(BookBar, { onOptions: () => undefined, onSystem: () => undefined, onUndo: () => undefined });
    return React.createElement(PagesProvider, { value: { viewer, dispatch }, children: React.createElement(BookViewProvider, { value: view, children: [React.cloneElement(bar, { key: 'bar' }), React.cloneElement(page, { key: 'page' })] }) });
  }
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, right: 300, bottom: 400, x: 0, y: 0, width: 300, height: 400, toJSON: () => ({}) });
  Object.defineProperty(HTMLElement.prototype, 'setPointerCapture', { configurable: true, value: () => undefined });
  unloadAfterTest(() => {
    root.unmount();
    host.remove();
    vi.restoreAllMocks();
  });
  act(() => root.render(React.createElement(PanelProvider, { value: panelOf(session, { settings: { setPageLayout: () => undefined } as unknown as ImporterSettings }), children: React.createElement(Book) })));
  return { host, teacher };
}

const addButton = (host: HTMLElement): HTMLButtonElement | undefined => [...host.querySelectorAll('button')].find((each) => each.textContent === 'Add statblock');

/** A drag on the page from one point to another, in the page's pixels on screen. */
function drag(host: HTMLElement, shift = false): void {
  const page = host.querySelector('.asi-book-page');
  const at = (type: string, x: number, y: number): void => act(() => { page?.dispatchEvent(new MouseEvent(type, { bubbles: true, button: 0, clientX: x, clientY: y, shiftKey: shift })); });
  at('pointerdown', 20, 20);
  at('pointermove', 200, 300);
  at('pointerup', 200, 300);
}

describe('Add statblock on a book taught by boxes', () => {
  it('is pressed while a box is to be drawn and goes off once the box is drawn; a part drawn with Shift keeps it on for the next', () => {
    const { host, teacher } = open();
    act(() => addButton(host)?.click());
    // The page names the tool it is drawn on with: a question's card lets a drag through on a page armed for pointing only.
    expect([addButton(host)?.getAttribute('aria-pressed'), host.querySelector('.asi-book-page')?.getAttribute('data-drawing')]).toEqual(['true', 'box']);
    drag(host);
    expect([teacher.box.mock.calls.length, addButton(host)?.getAttribute('aria-pressed')]).toEqual([1, 'false']);
    act(() => addButton(host)?.click());
    drag(host, true);
    expect([teacher.addPart.mock.calls.length, addButton(host)?.getAttribute('aria-pressed')]).toEqual([1, 'true']);
  });
});
