// @vitest-environment jsdom
import React, { act, useMemo, useReducer } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BookSession } from '../../src/book/BookSession';
import { t } from '../../src/i18n';
import { PlaceInbox } from '../../src/read/placeInbox';
import { PageTexts } from '../../src/read/pageTexts';
import type { Highlight } from '../../src/read/readerTypes';
import { draftOf } from '../../src/scanJob/book/bookDraft';
import type { ImporterSettings } from '../../src/plugin/importerSettings';
import { PanelProvider } from '../../src/ui/panel/PanelContext';
import { ReaderView } from '../../src/ui/read/ReaderView';
import { PagesProvider } from '../../src/ui/read/PagesContext';
import { ScanKeys } from '../../src/ui/read/scanKeys';
import { initialViewer, viewerReducer } from '../../src/ui/scan/book/viewerState';
import { bookPdf } from '../scanJob/scanFixtures';
import { memoryReader } from './readerFixtures';
import { panelOf } from '../support/panelStandIn';
import { sessionStandIn } from '../support/sessionStandIn';

/**
 * The reader's way back through its jumps: each jump keeps the page it was made from; Back (its button, Alt+Left, the
 * mouse's back button) returns there across several hops and Forward goes on again; a page turned keeps nothing; the
 * way is the book's, kept as its view is mounted anew; and no jump changes the zoom or the layout.
 */

vi.mock('../../src/ui/read/SpreadView', () => ({ SpreadView: (): React.JSX.Element => React.createElement('div', { className: 'spread' }) }));

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

const PAGES = 40;
const highlight = (id: string, page: number): Highlight => ({ id, page, rects: [[72, 100, 300, 112]], text: `On page ${page + 1}`, color: 'yellow', createdAt: 1 });

let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.replaceChildren();
});

function Read(): React.JSX.Element {
  const [viewer, dispatch] = useReducer(viewerReducer, undefined, () => ({ ...initialViewer(2), zoom: 2, layout: 'single' as const }));
  const value = useMemo(() => ({ viewer, dispatch }), [viewer]);
  const view = React.createElement('output', { key: 'page', 'data-page': viewer.page, 'data-zoom': viewer.zoom, 'data-layout': viewer.layout });
  return React.createElement(PagesProvider, { value, children: [React.createElement(ReaderView, { key: 'read', inbox: new PlaceInbox(), compact: false, floating: false, statblocks: [] }), view] });
}

function session(): BookSession {
  const draft = draftOf(bookPdf('f00d', 'Book.pdf', PAGES), [], { templateId: null, createMode: 'new', folder: 'Book' });
  const reader = memoryReader(draft.pdf);
  reader.edit({ type: 'highlight', highlight: highlight('h1', 6) });
  reader.edit({ type: 'highlight', highlight: highlight('h2', 20) });
  return sessionStandIn({ reader, document: { info: { outline: [], pageCount: PAGES }, pageSize: () => ({ width: 600, height: 800 }) }, texts: new PageTexts(() => Promise.resolve([])) }, { state: { draft } }).session;
}

function mount(job: BookSession, keys: ScanKeys): HTMLElement {
  const host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  act(() => root?.render(React.createElement(PanelProvider, { value: panelOf(job, { keys, settings: { setPageLayout: () => undefined } as unknown as ImporterSettings }), children: React.createElement(Read) })));
  act(() => [...host.querySelectorAll<HTMLElement>('.asi-reader-side [role="radio"]')].find((each) => each.textContent === 'Highlights')?.click());
  return host;
}

const shown = (host: HTMLElement): string => `${host.querySelector('output')?.getAttribute('data-page')}`;
const backButton = (host: HTMLElement): HTMLElement | null => host.querySelector('.asi-reader-bar__back');
const goTo = (host: HTMLElement, at: number): void => act(() => host.querySelectorAll<HTMLElement>('.asi-reader-side__highlight button.asi-reader-side__row')[at]?.click());
const key = (keys: ScanKeys, direction: -1 | 1): boolean => {
  let used = false;
  act(() => {
    used = keys.history(direction, new KeyboardEvent('keydown', { key: direction < 0 ? 'ArrowLeft' : 'ArrowRight', altKey: true }));
  });
  return used;
};

describe('the way back through a book\'s jumps', () => {
  it('shows Back only after a jump, and returns across several hops, forward again by Alt+Right', () => {
    const keys = new ScanKeys();
    const host = mount(session(), keys);
    const before = backButton(host);
    goTo(host, 0);
    goTo(host, 1);
    const label = backButton(host)?.getAttribute('aria-label');
    act(() => backButton(host)?.click());
    const once = shown(host);
    key(keys, -1);
    const twice = shown(host);
    const nowhere = key(keys, -1);
    key(keys, 1);
    expect([before, label, once, twice, nowhere, shown(host), backButton(host) !== null]).toEqual([null, t('reader.back', { page: 7 }), '6', '2', false, '6', true]);
  });

  it('keeps nothing for a page turned, goes back by the mouse\'s back button, and keeps the zoom and the layout of every jump', () => {
    const keys = new ScanKeys();
    const host = mount(session(), keys);
    goTo(host, 1);
    act(() => void keys.step(1, new KeyboardEvent('keydown', { key: 'ArrowRight' })));
    const turned = shown(host);
    act(() => void host.querySelector('.asi-reader')?.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 3 })));
    const output = host.querySelector('output');
    expect([turned, shown(host), output?.getAttribute('data-zoom'), output?.getAttribute('data-layout')]).toEqual(['21', '2', '2', 'single']);
  });

  it('is the book\'s: its view mounted anew finds the way back as it was left', () => {
    const job = session();
    const host = mount(job, new ScanKeys());
    goTo(host, 1);
    act(() => root?.unmount());
    const again = mount(job, new ScanKeys());
    expect(backButton(again)?.getAttribute('aria-label')).toBe(t('reader.back', { page: 3 }));
  });
});
