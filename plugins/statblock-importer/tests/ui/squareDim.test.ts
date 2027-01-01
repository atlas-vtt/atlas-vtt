// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { draftOf } from '../../src/scanJob/book/bookDraft';
import type { BookSession } from '../../src/book/BookSession';
import { ArtSources } from '../../src/ui/scan/book/artSources';
import { BookViewProvider } from '../../src/ui/scan/book/BookContext';
import { PageView } from '../../src/ui/scan/book/PageView';
import { initialViewer, viewerReducer, type ViewerAction, type ViewerState } from '../../src/ui/scan/book/viewerState';
import { PanelProvider } from '../../src/ui/panel/PanelContext';
import { panelOf } from '../support/panelStandIn';
import { createCutStage } from '../../src/ui/cut/cutStage';
import { WordCache } from '../../src/ui/scan/book/wordCache';
import { ScanKeys } from '../../src/ui/read/scanKeys';
import { bookPdf } from '../scanJob/scanFixtures';
import { sessionStandIn } from '../support/sessionStandIn';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

const PAGE = { width: 600, height: 800 };

/** A job as far as a page of the book reads it: its size, an empty draft, no render ever done, no Atlas. */
function job(): BookSession {
  const draft = draftOf(bookPdf('f00d', 'B.pdf', 4), [], { templateId: null, createMode: 'new', folder: 'B' });
  return sessionStandIn({
    document: { info: { pageCount: 4 }, pageSize: () => PAGE, cachedPageImage: () => null, pageImage: () => new Promise(() => undefined) },
    atlas: { subscribe: () => () => undefined, getSnapshot: () => null },
  }, { state: { draft } }).session;
}

const art = new ArtSources({ vaultSrc: () => null, cropPicture: () => new Promise(() => undefined) });
let root: Root | null = null;

/** Two pages of a spread under the viewer `viewer`. */
function spread(host: HTMLElement, scanJob: BookSession, viewer: ViewerState): void {
  const pages = [1, 2].map((page) => React.createElement(PageView, { key: page, page, width: 300, height: 400, scale: 1, base: 1, onEmptyPress: () => undefined }));
  const value = { viewer, dispatch: () => undefined, drawn: () => undefined, art, keys: new ScanKeys(), words: new WordCache(async () => []), stage: createCutStage() };
  root ??= createRoot(host);
  const tree = React.createElement(PanelProvider, { value: panelOf(scanJob), children: React.createElement(BookViewProvider, { value, children: pages }) });
  act(() => root?.render(tree));
}

function viewerAfter(...actions: ViewerAction[]): ViewerState {
  return actions.reduce(viewerReducer, initialViewer(1));
}

/** Whether each page of the spread is dimmed now. */
function dimmed(host: HTMLElement): boolean[] {
  return [...host.querySelectorAll('.asi-book-page')].map((page) => page.querySelector('.asi-book-dim[data-active]') !== null);
}

/** Whether each page of the spread is dimmed whole, with no square left bright. */
function whole(host: HTMLElement): boolean[] {
  return [...host.querySelectorAll('.asi-book-dim')].map((dim) => dim.hasAttribute('data-whole'));
}

// jsdom draws no canvas; the pages have no render to draw anyway.
beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});

afterEach(() => {
  vi.restoreAllMocks();
  act(() => root?.unmount());
  root = null;
});

describe('the page beyond a square being worked on', () => {
  it('is dimmed while a square is moved, the facing page whole, and no longer once it is let go', () => {
    const host = document.createElement('div');
    const scanJob = job();
    const held = viewerAfter({ type: 'editStart', of: { kind: 'token', id: 't1' }, page: 2, grip: 'move', rect: [60, 80, 160, 180], at: { x: 100, y: 100 } }, { type: 'editMove', at: { x: 160, y: 100 } });
    spread(host, scanJob, held);
    expect(dimmed(host)).toEqual([true, true]);
    expect(whole(host)).toEqual([true, false]);
    const hole = host.querySelectorAll<HTMLElement>('.asi-book-dim__hole')[1];
    // The square moved 60 points right on a page 600 wide: 20 % in, 100 points wide.
    expect([hole?.style.left, hole?.style.width]).toEqual(['20%', `${(100 / 600) * 100}%`]);
    spread(host, scanJob, viewerReducer(held, { type: 'editEnd' }));
    expect(dimmed(host)).toEqual([false, false]);
    // It fades out as it was: where the square was, and the facing page whole.
    expect(hole?.style.left).toBe('20%');
    expect(whole(host)).toEqual([true, false]);
  });

  it('is dimmed while a square is drawn', () => {
    const host = document.createElement('div');
    const scanJob = job();
    const drawing = viewerAfter({ type: 'mode', mode: 'tokens' }, { type: 'dragStart', page: 1, at: { x: 10, y: 10 } }, { type: 'dragMove', at: { x: 90, y: 90 } });
    spread(host, scanJob, drawing);
    expect(dimmed(host)).toEqual([true, true]);
    expect(whole(host)).toEqual([false, true]);
    spread(host, scanJob, viewerReducer(drawing, { type: 'dragEnd' }));
    expect(dimmed(host)).toEqual([false, false]);
  });
});
