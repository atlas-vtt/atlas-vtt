// @vitest-environment jsdom
import React, { act, useMemo, useReducer } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BookSession } from '../../src/book/BookSession';
import type { ImporterSettings } from '../../src/plugin/importerSettings';
import { PageTexts } from '../../src/read/pageTexts';
import { PlaceInbox } from '../../src/read/placeInbox';
import type { PageLayout } from '../../src/read/spreads';
import { draftOf } from '../../src/scanJob/book/bookDraft';
import type { OutlineEntry } from '../../src/source/pdfTypes';
import { PanelProvider } from '../../src/ui/panel/PanelContext';
import { PagesProvider } from '../../src/ui/read/PagesContext';
import type { PageViewAction } from '../../src/ui/read/pageView';
import { ReaderView } from '../../src/ui/read/ReaderView';
import { initialViewer, viewerReducer } from '../../src/ui/scan/book/viewerState';
import { bookPdf } from '../scanJob/scanFixtures';
import { panelOf } from '../support/panelStandIn';
import { sessionStandIn } from '../support/sessionStandIn';
import { memoryReader } from './readerFixtures';

// The spread needs a laid out page; what counts here is the side panel's list.
vi.mock('../../src/ui/read/SpreadView', () => ({
  SpreadView: (): React.JSX.Element => React.createElement('div', { className: 'spread' }),
}));

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

const PAGES = 20;
const entry = (title: string, page: number, children: readonly OutlineEntry[] = []): OutlineEntry => ({ title, page, top: null, children });
/** Wilds begins on page 4 of the book (the left of two) with Marsh on the same page and Fen on the right one; Caves on a right page further on. */
const OUTLINE = [entry('Wilds', 3, [entry('Marsh', 3), entry('Fen', 4)]), entry('Caves', 8), entry('Deeps', 12)];

let root: Root | null = null;
let turn: (action: PageViewAction) => void = () => undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.replaceChildren();
});

function Read({ session, layout }: { session: BookSession; layout: PageLayout }): React.JSX.Element {
  const [viewer, dispatch] = useReducer(viewerReducer, undefined, () => initialViewer(0, layout));
  const value = useMemo(() => ({ viewer, dispatch }), [viewer]);
  const inbox = useMemo(() => new PlaceInbox(), []);
  turn = (action) => act(() => dispatch(action));
  return React.createElement(PagesProvider, { value, children: React.createElement(ReaderView, { inbox, compact: false, floating: false, statblocks: [] }) });
}

/** The Read tab of a twenty-page book with the outline, its side panel open on the contents. */
function mounted(layout: PageLayout = 'spread'): HTMLElement {
  const draft = draftOf(bookPdf('f00d', 'Book.pdf', PAGES), [], { templateId: null, createMode: 'new', folder: 'Book' });
  const session = sessionStandIn({
    reader: memoryReader(draft.pdf),
    document: { info: { outline: OUTLINE, pageCount: PAGES }, pageSize: () => ({ width: 600, height: 800 }) },
    texts: new PageTexts(() => Promise.resolve([])),
  }, { state: { draft } }).session;
  const host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  act(() => root?.render(React.createElement(PanelProvider, { value: panelOf(session, { settings: { setPageLayout: () => undefined } as unknown as ImporterSettings }), children: React.createElement(Read, { session, layout }) })));
  return host;
}

/** The titles of the entries marked as the one the reader is at. */
const current = (host: HTMLElement): string[] => [...host.querySelectorAll('.asi-reader-side__row[aria-current="true"] .asi-reader-side__text')].map((each) => each.textContent ?? '');
const goto = (page: number): void => turn({ type: 'goto', page, pageCount: PAGES });
function press(host: HTMLElement, title: string): void {
  const row = [...host.querySelectorAll<HTMLElement>('.asi-reader-side__row')].find((each) => each.querySelector('.asi-reader-side__text')?.textContent === title);
  if (!row) throw new Error(`no entry ${title}`);
  act(() => row.click());
}

describe('the contents list\'s current entry', () => {
  it('marks no entry before the first, then one at a time as the pages turn: the first that begins on the pages shown, else the section they lie in', () => {
    const host = mounted();
    const seen: string[][] = [current(host)];
    // Page 4 is the right one of the two that page 3 shows: the entry that begins on the left one stays.
    for (const page of [3, 4, 5, 7, 10, 12, 19]) {
      goto(page);
      seen.push(current(host));
    }
    turn({ type: 'step', step: -1, pageCount: PAGES });
    seen.push(current(host));
    expect(seen).toEqual([[], ['Wilds'], ['Wilds'], ['Fen'], ['Caves'], ['Caves'], ['Deeps'], ['Deeps'], ['Deeps']]);
  });

  it('keeps the entry pressed as the current one while its page is shown, on the right page of two and among several of one page', () => {
    const host = mounted();
    // Opened by hand, Wilds stays open while the reader is elsewhere.
    act(() => host.querySelector<HTMLElement>('.asi-reader-side__fold')?.click());
    press(host, 'Fen');
    expect(current(host)).toEqual(['Fen']);
    press(host, 'Marsh');
    expect(current(host)).toEqual(['Marsh']);
    press(host, 'Caves');
    expect(current(host)).toEqual(['Caves']);
    press(host, 'Marsh');
    // Its pages left and come back to by another way: what was pressed there is forgotten.
    goto(10);
    goto(3);
    expect(current(host)).toEqual(['Wilds']);
  });

  it('marks the entry of the one page shown where pages are shown alone', () => {
    const host = mounted('single');
    goto(4);
    expect(current(host)).toEqual(['Fen']);
    goto(3);
    expect(current(host)).toEqual(['Wilds']);
    press(host, 'Marsh');
    expect(current(host)).toEqual(['Marsh']);
  });

  it('still marks the current entry among what a search of the list shows, and not where it is not among it', () => {
    const host = mounted();
    goto(8);
    const field = host.querySelector<HTMLInputElement>('.asi-reader-side__search-field');
    const type = (text: string): void => act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(field, text);
      field?.dispatchEvent(new Event('input', { bubbles: true }));
    });
    type('cav');
    expect(current(host)).toEqual(['Caves']);
    type('deep');
    expect(current(host)).toEqual([]);
  });
});
