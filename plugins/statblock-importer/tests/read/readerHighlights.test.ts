// @vitest-environment jsdom
import React, { act, useMemo, useReducer } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PlaceInbox } from '../../src/read/placeInbox';
import { PageTexts } from '../../src/read/pageTexts';
import type { BookReader } from '../../src/read/BookReader';
import type { Highlight } from '../../src/read/readerTypes';
import { draftOf } from '../../src/scanJob/book/bookDraft';
import type { ImporterSettings } from '../../src/plugin/importerSettings';
import { PanelProvider } from '../../src/ui/panel/PanelContext';
import { ReaderView } from '../../src/ui/read/ReaderView';
import { PagesProvider } from '../../src/ui/read/PagesContext';
import { initialViewer, viewerReducer } from '../../src/ui/scan/book/viewerState';
import { bookPdf } from '../scanJob/scanFixtures';
import { memoryReader } from './readerFixtures';
import { panelOf } from '../support/panelStandIn';
import { sessionStandIn } from '../support/sessionStandIn';

// The spread needs a laid out page; here it says what the reader shows on the pages: a highlight's own popover, or its place lit.
vi.mock('../../src/ui/read/SpreadView', async () => {
  const { useReader } = await import('../../src/ui/read/ReaderContext');
  return { SpreadView: (): React.JSX.Element => React.createElement('div', { className: 'spread', 'data-shows': useReader().focus.kind }) };
});

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

const PAGES = 40;

function highlight(id: string, page: number, text: string): Highlight {
  return { id, page, rects: [[72, 100, 300, 112]], text, color: 'yellow', createdAt: 1 };
}

let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.replaceChildren();
});

function Read({ inbox }: { inbox: PlaceInbox }): React.JSX.Element {
  const [viewer, dispatch] = useReducer(viewerReducer, undefined, () => initialViewer(0));
  const value = useMemo(() => ({ viewer, dispatch }), [viewer]);
  const view = React.createElement('output', { key: 'page', 'data-page': viewer.page });
  return React.createElement(PagesProvider, { value, children: [React.createElement(ReaderView, { key: 'read', inbox, compact: false, floating: false, statblocks: [] }), view] });
}

/** The Read tab of a book with two highlights, its side panel on Highlights. */
function mounted(): { readonly host: HTMLElement; readonly reader: BookReader } {
  const draft = draftOf(bookPdf('f00d', 'Book.pdf', PAGES), [], { templateId: null, createMode: 'new', folder: 'Book' });
  const reader = memoryReader(draft.pdf);
  reader.edit({ type: 'highlight', highlight: highlight('h1', 6, 'Open the gate at dusk') });
  reader.edit({ type: 'highlight', highlight: highlight('h2', 20, 'The mill wheel turns') });
  const scanJob = sessionStandIn({ reader, document: { info: { outline: [], pageCount: PAGES }, pageSize: () => ({ width: 600, height: 800 }) }, texts: new PageTexts(() => Promise.resolve([])) }, { state: { draft } }).session;
  const panel = panelOf(scanJob, { settings: { setPageLayout: () => undefined } as unknown as ImporterSettings });
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root?.render(React.createElement(PanelProvider, { value: panel, children: React.createElement(Read, { inbox: new PlaceInbox() }) })));
  const tab = [...host.querySelectorAll<HTMLElement>('.asi-reader-side [role="radio"]')].find((each) => each.textContent === 'Highlights');
  act(() => tab?.click());
  return { host, reader };
}

const rows = (host: HTMLElement): string[] => [...host.querySelectorAll('.asi-reader-side__highlight .asi-reader-side__text')].map((each) => each.textContent ?? '');
const field = (host: HTMLElement): HTMLInputElement | null => host.querySelector<HTMLInputElement>('.asi-reader-side__highlight .asi-book-marks__input');

function type(input: HTMLInputElement | null, text: string, key: string): void {
  if (!input) throw new Error('no name is being typed');
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  act(() => void input.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })));
}

describe('the highlights in the Read tab\'s side panel', () => {
  it('turn to a highlight\'s page and light its place, without opening the highlight\'s own popover', () => {
    const { host } = mounted();
    act(() => host.querySelectorAll<HTMLElement>('.asi-reader-side__highlight button.asi-reader-side__row')[1]?.click());
    expect([host.querySelector('output')?.dataset.page, host.querySelector<HTMLElement>('.spread')?.dataset.shows]).toEqual(['20', 'flash']);
  });

  it('are listed by their text until they are given a name, which Enter keeps and an emptied name takes away again', () => {
    const { host, reader } = mounted();
    expect(rows(host)).toEqual(['Open the gate at dusk', 'The mill wheel turns']);
    act(() => host.querySelector<HTMLElement>('.asi-reader-side__highlight [aria-label="Rename highlight"]')?.click());
    // Unnamed, the field is empty over the text the row showed: typing replaces it, and leaving it empty keeps the text.
    expect([field(host)?.value, field(host)?.placeholder, field(host)?.getAttribute('aria-label'), host.ownerDocument.activeElement === field(host)]).toEqual(['', 'Open the gate at dusk', 'Name of the highlight', true]);
    type(field(host), '  The   gate ', 'Enter');
    expect([rows(host), reader.store.getState().highlights[0]?.name, reader.store.getState().highlights[0]?.text]).toEqual([['The gate', 'The mill wheel turns'], 'The gate', 'Open the gate at dusk']);
    expect(host.ownerDocument.activeElement).toBe(host.querySelector('.asi-reader-side__highlight button.asi-reader-side__row'));
    act(() => host.querySelector<HTMLElement>('.asi-reader-side__highlight [aria-label="Rename highlight"]')?.click());
    expect(field(host)?.value).toBe('The gate');
    type(field(host), '', 'Enter');
    expect([rows(host), 'name' in (reader.store.getState().highlights[0] ?? {})]).toEqual([['Open the gate at dusk', 'The mill wheel turns'], false]);
  });

  it('keep the name a highlight had when Escape gives the typing up', () => {
    const { host, reader } = mounted();
    act(() => reader.edit({ type: 'nameHighlight', id: 'h2', name: 'Mill' }));
    act(() => host.querySelectorAll<HTMLElement>('.asi-reader-side__highlight [aria-label="Rename highlight"]')[1]?.click());
    type(field(host), 'Wheel', 'Escape');
    expect([rows(host), field(host)]).toEqual([['Open the gate at dusk', 'Mill'], null]);
  });
});
