// @vitest-environment jsdom
import React, { act, useMemo, useReducer } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../src/i18n';
import { labelNumbers } from '../../src/read/pageNumbers';
import { PlaceInbox } from '../../src/read/placeInbox';
import { PageTexts } from '../../src/read/pageTexts';
import type { ReaderLine, ReaderPage } from '../../src/read/readerTypes';
import { draftOf } from '../../src/scanJob/book/bookDraft';
import type { ImporterSettings } from '../../src/plugin/importerSettings';
import { PanelProvider } from '../../src/ui/panel/PanelContext';
import { PageNumbersProvider } from '../../src/ui/read/PageNumbersContext';
import { PageReferenceLinks } from '../../src/ui/read/PageReferenceLinks';
import { ReaderProvider, type PagePlace, type Reader } from '../../src/ui/read/ReaderContext';
import { IDLE } from '../../src/ui/read/readerFocus';
import { ReaderView } from '../../src/ui/read/ReaderView';
import { PagesProvider } from '../../src/ui/read/PagesContext';
import { initialViewer, viewerReducer } from '../../src/ui/scan/book/viewerState';
import { bookPdf } from '../scanJob/scanFixtures';
import { memoryReader } from './readerFixtures';
import { panelOf } from '../support/panelStandIn';
import { sessionStandIn } from '../support/sessionStandIn';

/**
 * A book whose PDF labels its pages ("i", "ii", then "1" on the third page): the reader shows the printed numbers in
 * its bar, its field, its bookmarks, its highlights and its contents, takes a printed number typed (and "#" for the
 * file's count), and makes the page references in a page's text links to the pages they name.
 */

vi.mock('../../src/ui/read/SpreadView', () => ({ SpreadView: (): React.JSX.Element => React.createElement('div', { className: 'spread' }) }));

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

const PAGES = 40;
const LABELS = Array.from({ length: PAGES }, (_, page) => (page === 0 ? 'i' : page === 1 ? 'ii' : String(page - 1)));

let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.replaceChildren();
});

function Read(): React.JSX.Element {
  const [viewer, dispatch] = useReducer(viewerReducer, undefined, () => ({ ...initialViewer(13), layout: 'single' as const }));
  const value = useMemo(() => ({ viewer, dispatch }), [viewer]);
  return React.createElement(PagesProvider, { value, children: [React.createElement(ReaderView, { key: 'read', inbox: new PlaceInbox(), compact: false, floating: false, statblocks: [] }), React.createElement('output', { key: 'page', 'data-page': viewer.page })] });
}

async function mounted(): Promise<HTMLElement> {
  const draft = draftOf(bookPdf('f00d', 'Book.pdf', PAGES), [], { templateId: null, createMode: 'new', folder: 'Book' });
  const reader = memoryReader(draft.pdf);
  reader.edit({ type: 'toggleBookmark', page: 21 });
  reader.edit({ type: 'highlight', highlight: { id: 'h1', page: 30, rects: [[72, 100, 300, 112]], text: 'The gate', color: 'yellow', createdAt: 1 } });
  const outline = [{ title: 'Lair', page: 12, top: null, children: [] }];
  const document_ = { info: { outline, pageCount: PAGES }, pageSize: () => ({ width: 600, height: 800 }), pageLabels: () => Promise.resolve(LABELS) };
  const job = sessionStandIn({ reader, document: document_, texts: new PageTexts(() => Promise.resolve([])) }, { state: { draft } }).session;
  const host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  act(() => root?.render(React.createElement(PanelProvider, { value: panelOf(job, { settings: { setPageLayout: () => undefined } as unknown as ImporterSettings }), children: React.createElement(Read) })));
  await act(async () => undefined);
  return host;
}

const side = (host: HTMLElement, list: string): string[] => {
  act(() => [...host.querySelectorAll<HTMLElement>('.asi-reader-side [role="radio"]')].find((each) => each.textContent === list)?.click());
  return [...host.querySelectorAll('.asi-reader-side__page, .asi-book-marks__go, .asi-reader-side__heading')].map((each) => each.textContent ?? '');
};

function typePage(host: HTMLElement, text: string): string {
  act(() => host.querySelector<HTMLElement>('.asi-book-bar__where')?.click());
  const field = host.querySelector<HTMLInputElement>('.asi-book-bar__page-field');
  if (!field) throw new Error('no field');
  const shown = field.value;
  act(() => {
    Reflect.get(Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value') ?? {}, 'set')?.call(field, text);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
  act(() => void field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })));
  return shown;
}

describe('the numbers the pages print', () => {
  it('are shown in the bar, the contents, the bookmarks and the highlights, and typed into the field; "#" is the file\'s count', async () => {
    const host = await mounted();
    const bar = host.querySelector('.asi-book-bar__where')?.textContent;
    const contents = side(host, t('reader.side.contents'));
    const bookmarks = side(host, t('reader.side.bookmarks'));
    const highlights = side(host, t('reader.side.highlights'));
    const inField = typePage(host, 'ii');
    const roman = host.querySelector('output')?.getAttribute('data-page');
    typePage(host, '30');
    const printed = host.querySelector('output')?.getAttribute('data-page');
    typePage(host, '#30');
    expect([bar, contents, bookmarks.some((each) => each.includes(t('book.find.page', { page: 20 }))), highlights, inField, roman, printed, host.querySelector('output')?.getAttribute('data-page')]).toEqual([
      t('book.pageLabel', { page: 12 }), ['11'], true, [t('book.find.page', { page: 29 })], '12', '1', '31', '29',
    ]);
  });
});

/** A page's text as the reader reads it, one line each, its characters ten points wide. */
function pageOf(...texts: string[]): ReaderPage {
  let first = 0;
  const lines = texts.map((text, at): ReaderLine => {
    const y = 100 + at * 20;
    const line = { text, first, boxes: [...text].flatMap((_, index) => [50 + index * 10, y, 60 + index * 10, y + 12]), box: [50, y, 50 + text.length * 10, y + 12] as const, dir: [1, 0] as const };
    first += text.length;
    return line;
  });
  return { lines, links: [], toPage: null };
}

describe('the page references in a page\'s text', () => {
  function references(numbers: ReturnType<typeof labelNumbers>, ...texts: string[]): { labels: (string | null)[]; went: PagePlace[]; press: () => void } {
    const went: PagePlace[] = [];
    const reader: Reader = { focus: IDLE, dispatchFocus: () => undefined, mark: null, go: (place) => void went.push(place), link: () => null };
    const host = document.body.appendChild(document.createElement('div'));
    root = createRoot(host);
    const links = React.createElement(PageReferenceLinks, { data: pageOf(...texts), pageIndex: 5, page: { width: 600, height: 800 } });
    act(() => root?.render(numbers ? React.createElement(ReaderProvider, { value: reader, children: React.createElement(PageNumbersProvider, { value: numbers, children: links }) }) : React.createElement(ReaderProvider, { value: reader, children: links })));
    const buttons = [...host.querySelectorAll<HTMLButtonElement>('.asi-reader-reference')];
    return { labels: buttons.map((each) => each.getAttribute('aria-label')), went, press: () => act(() => buttons[0]?.click()) };
  }

  it('links each to the page that prints its number, and a press goes there', () => {
    const found = references(labelNumbers(LABELS), 'Read more on page 12, or pp. 20–21.', 'The goblin waits 30 feet away with 12 gp.');
    found.press();
    expect([found.labels, found.went]).toEqual([[t('reader.link.toPage', { page: 12 }), t('reader.link.toPage', { page: 20 }), t('reader.link.toPage', { page: 21 })], [{ page: 13, top: null }]]);
  });

  it('links none where the numbering is not known, to a page the book does not have, or to the page itself', () => {
    expect([references(null, 'see page 12').labels, references(labelNumbers(LABELS), 'see page 99, and p. 4 here').labels]).toEqual([[], []]);
  });
});
