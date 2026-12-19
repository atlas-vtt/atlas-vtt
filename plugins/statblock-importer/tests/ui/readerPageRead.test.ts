// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createStore } from 'zustand/vanilla';
import { pagesDrawn } from '../../src/panels/flight/flightPlaces';
import { PanelProvider } from '../../src/ui/panel/PanelContext';
import { ReaderPage } from '../../src/ui/read/ReaderPage';
import { ReaderProvider } from '../../src/ui/read/ReaderContext';
import { IDLE } from '../../src/ui/read/readerFocus';
import { WorkerTaskError } from '../../src/worker/protocol';
import { panelOf } from '../support/panelStandIn';
import { sessionStandIn } from '../support/sessionStandIn';
import type { ReaderPage as ReaderPageData } from '../../src/read/readerTypes';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

/** A page of the Read tab whose text and links the book's reader answers with `error`. */
async function pageRefused(error: Error): Promise<void> {
  const reader = { page: () => Promise.reject(error), store: createStore(() => ({ highlights: [] })) };
  const document_ = { pageSize: () => ({ width: 600, height: 800 }), cachedPageImage: () => null, pageImage: () => new Promise(() => undefined) };
  const { session } = sessionStandIn({ reader, document: document_ }, { extracted: false });
  const value = { focus: IDLE, dispatchFocus: () => undefined, mark: null, go: () => undefined, link: () => null };
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  const page = React.createElement(ReaderPage, { page: 0, width: 300, height: 400, scale: 1, base: 1, onEmptyPress: () => undefined });
  await act(async () => {
    root.render(React.createElement(PanelProvider, { value: panelOf(session), children: React.createElement(ReaderProvider, { value, children: page }) }));
    await Promise.resolve();
  });
  act(() => root.unmount());
}

describe('a page of the Read tab whose text cannot be read', () => {
  it('says nothing when its book was closed meanwhile, forgotten or the importer gone, and logs a real failure', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const ours = (): unknown[] => logged.mock.calls.filter((call) => String(call[0]).startsWith('[Atlas Statblock Importer]'));
    await pageRefused(new WorkerTaskError('disposed', 'The PDF reader was closed.'));
    expect(ours()).toEqual([]);
    await pageRefused(new WorkerTaskError('crashed', 'The PDF reader stopped.'));
    expect(ours()).toHaveLength(1);
  });
});

describe('the text layer on a Read page', () => {
  it('mounts only once the pointer enters the page and unmounts when it leaves without a selection', async () => {
    vi.stubGlobal('createEl', (tag: string) => document.createElement(tag));
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const text = 'Open the gate';
    const boxes = Array.from(text).flatMap((_, index) => [72 + index * 6, 100, 72 + (index + 1) * 6, 110]);
    const data: ReaderPageData = { lines: [{ text, first: 0, boxes, box: [72, 100, 150, 110], dir: [1, 0] }], links: [], toPage: null };
    const reader = { page: () => Promise.resolve(data), store: createStore(() => ({ highlights: [] })) };
    const document_ = { pageSize: () => ({ width: 600, height: 800 }), cachedPageImage: () => null, pageImage: () => new Promise(() => undefined) };
    const { session } = sessionStandIn({ reader, document: document_ }, { extracted: false });
    const value = { focus: IDLE, dispatchFocus: () => undefined, mark: null, go: () => undefined, link: () => null };
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    const page = React.createElement(ReaderPage, { page: 0, width: 300, height: 400, scale: 1, base: 1, onEmptyPress: () => undefined });
    await act(async () => {
      root.render(React.createElement(PanelProvider, { value: panelOf(session), children: React.createElement(ReaderProvider, { value, children: page }) }));
      await Promise.resolve();
    });
    const element = host.querySelector<HTMLElement>('.asi-reader-page');
    expect(host.querySelector('.asi-reader-text')).toBeNull();
    act(() => {
      element?.dispatchEvent(new MouseEvent('pointerover', { bubbles: true }));
    });
    expect(host.querySelectorAll('.asi-reader-text__span')).toHaveLength(1);
    act(() => {
      element?.dispatchEvent(new MouseEvent('pointerout', { bubbles: true }));
    });
    expect(host.querySelector('.asi-reader-text')).toBeNull();
    act(() => root.unmount());
    vi.unstubAllGlobals();
  });
});

describe('a Read page whose picture is not drawn yet', () => {
  it('is its paper alone, and a flight waiting on it reads it as not drawn', async () => {
    const reader = { page: () => new Promise<never>(() => undefined), store: createStore(() => ({ highlights: [] })) };
    const document_ = { pageSize: () => ({ width: 600, height: 800 }), cachedPageImage: () => null, pageImage: () => new Promise(() => undefined) };
    const { session } = sessionStandIn({ reader, document: document_ }, { extracted: false });
    const value = { focus: IDLE, dispatchFocus: () => undefined, mark: null, go: () => undefined, link: () => null };
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    const page = React.createElement(ReaderPage, { page: 0, width: 300, height: 400, scale: 1, base: 1, onEmptyPress: () => undefined });
    await act(async () => {
      root.render(React.createElement(PanelProvider, { value: panelOf(session), children: React.createElement(ReaderProvider, { value, children: page }) }));
      await Promise.resolve();
    });
    const shown = host.querySelector('.asi-reader-page');
    expect([...(shown?.children ?? [])].map((part) => part.className)).toEqual(['asi-book-page__canvas asi-region__canvas']);
    expect(pagesDrawn(host)).toBe(false);
    act(() => root.unmount());
  });
});
