// @vitest-environment jsdom
import React, { act, useMemo, useReducer } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../src/i18n';
import { PlaceInbox } from '../../src/read/placeInbox';
import { PageTexts } from '../../src/read/pageTexts';
import { draftOf } from '../../src/scanJob/book/bookDraft';
import type { OutlineEntry } from '../../src/source/pdfTypes';
import type { BookSession } from '../../src/book/BookSession';
import { PanelProvider } from '../../src/ui/panel/PanelContext';
import { PagesProvider } from '../../src/ui/read/PagesContext';
import { ReaderView } from '../../src/ui/read/ReaderView';
import { listenScanKeys, ScanKeys } from '../../src/ui/read/scanKeys';
import { initialViewer, viewerReducer } from '../../src/ui/scan/book/viewerState';
import { bookPdf } from '../scanJob/scanFixtures';
import { panelOf } from '../support/panelStandIn';
import { sessionStandIn } from '../support/sessionStandIn';
import { memoryReader } from './readerFixtures';

// The pages are what the focus goes back to; what they draw counts for nothing here.
vi.mock('../../src/ui/read/SpreadView', () => ({
  SpreadView: (): React.JSX.Element => React.createElement('div', { className: 'asi-book-spread', tabIndex: -1 }),
}));

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

const PAGES = 40;
const OUTLINE: readonly OutlineEntry[] = [
  { title: 'The Barrows', page: 2, top: null, children: [{ title: 'Crypt of the Wight', page: 6, top: null, children: [{ title: 'Treasure', page: 8, top: null, children: [] }] }] },
  { title: 'The Mire', page: 11, top: null, children: [{ title: 'Hag\'s Hut', page: 13, top: null, children: [] }] },
];

let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.replaceChildren();
});

function Read(): React.JSX.Element {
  const [viewer, dispatch] = useReducer(viewerReducer, undefined, () => initialViewer(0));
  const value = useMemo(() => ({ viewer, dispatch }), [viewer]);
  const inbox = useMemo(() => new PlaceInbox(), []);
  return React.createElement(PagesProvider, { value, children: [
    React.createElement(ReaderView, { key: 'read', inbox, compact: false, floating: false, statblocks: [] }),
    React.createElement('output', { key: 'page', 'data-page': viewer.page }),
  ] });
}

/** A forty-page book with an outline, two bookmarks (one named) and a highlight, read in a wide panel with its side panel open. */
function mounted(): { host: HTMLElement; job: BookSession; keys: ScanKeys } {
  const draft = draftOf(bookPdf('f00d', 'Book.pdf', PAGES), [], { templateId: null, createMode: 'new', folder: 'Book' });
  const job = sessionStandIn({
    reader: memoryReader(draft.pdf),
    document: { info: { outline: OUTLINE, pageCount: PAGES }, pageSize: () => ({ width: 600, height: 800 }) },
    texts: new PageTexts(() => Promise.resolve([])),
  }, { state: { draft } }).session;
  job.reader.edit({ type: 'toggleBookmark', page: 4 });
  job.reader.edit({ type: 'toggleBookmark', page: 21 });
  job.reader.edit({ type: 'nameBookmark', page: 21, name: 'Bog lights' });
  job.reader.edit({ type: 'highlight', highlight: { id: 'h1', page: 9, rects: [[10, 10, 90, 20]], text: 'The wight wakes at dusk', color: 'yellow', createdAt: 1 } });
  const keys = new ScanKeys();
  const host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  act(() => root?.render(React.createElement(PanelProvider, { value: panelOf(job, { keys }), children: React.createElement(Read) })));
  return { host, job, keys };
}

const field = (host: HTMLElement): HTMLInputElement => {
  const found = host.querySelector<HTMLInputElement>('.asi-reader-side__search-field');
  if (!found) throw new Error('no search');
  return found;
};

function type(host: HTMLElement, text: string): void {
  const input = field(host);
  act(() => {
    input.focus();
    Reflect.get(Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value') ?? {}, 'set')?.call(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

function press(target: Element, key: string): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  act(() => target.dispatchEvent(event));
  return event;
}

const tab = (host: HTMLElement, name: string): void => act(() => [...host.querySelectorAll<HTMLElement>('.asi-reader-side [role="radio"]')].find((each) => each.textContent === name)?.click());
const rows = (host: HTMLElement): string[] => [...host.querySelectorAll('.asi-reader-side__body :is(.asi-reader-side__text, .asi-book-marks__go, .asi-book-marks__empty)')].map((each) => each.textContent ?? '');
const page = (host: HTMLElement): string | null | undefined => host.querySelector('output')?.getAttribute('data-page');

describe('the search of each side list', () => {
  it('keeps each list\'s own text, as the lists switch and as the side panel closes and opens', () => {
    const { host } = mounted();
    type(host, 'treasure');
    tab(host, t('reader.side.bookmarks'));
    const bookmarks = [field(host).value, rows(host)];
    type(host, 'bog');
    tab(host, t('reader.side.contents'));
    const contents = [field(host).value, rows(host)];
    act(() => host.querySelector<HTMLElement>(`[aria-label="${t('reader.side.hide')}"]`)?.click());
    act(() => host.querySelector<HTMLElement>(`[aria-label="${t('reader.side.show')}"]`)?.click());
    tab(host, t('reader.side.bookmarks'));
    expect([bookmarks, contents, [field(host).value, rows(host)]]).toEqual([
      ['', ['p. 5', 'p. 22· Bog lights']],
      ['treasure', ['The Barrows', 'Crypt of the Wight', 'Treasure']],
      ['bog', ['p. 22· Bog lights']],
    ]);
  });

  it('finds highlights by their text, and says so in one line where nothing is found', () => {
    const { host } = mounted();
    tab(host, t('reader.side.highlights'));
    type(host, 'DUSK wight');
    const found = rows(host);
    type(host, 'dragon');
    expect([found, rows(host)]).toEqual([['The wight wakes at dusk'], [t('reader.side.search.none')]]);
  });

  it('finds a highlight by its note, which its row marks with a quiet sign', () => {
    const { host, job } = mounted();
    tab(host, t('reader.side.highlights'));
    const signs = host.querySelectorAll(`[aria-label="${t('reader.note.has')}"]`).length;
    act(() => job.reader.edit({ type: 'noteHighlight', id: 'h1', note: '## Barrow\n- the **ferryman** lies' }));
    type(host, 'ferryman');
    expect([signs, rows(host), host.querySelectorAll(`.asi-reader-side__highlight [aria-label="${t('reader.note.has')}"]`).length]).toEqual([0, ['The wight wakes at dusk'], 1]);
  });

  it('goes to the first result on Enter and keeps the text', () => {
    const { host } = mounted();
    type(host, 'hut');
    press(field(host), 'Enter');
    expect([page(host), field(host).value]).toEqual(['13', 'hut']);
  });

  it('leads into the list on ArrowDown, and from its first row back to the search on ArrowUp, turning no page', () => {
    const { host, keys } = mounted();
    const turned = vi.fn();
    keys.use(turned);
    const unlisten = listenScanKeys(host, keys);
    type(host, 'mire');
    press(field(host), 'ArrowDown');
    const first = document.activeElement?.textContent;
    const up = press(document.activeElement ?? host, 'ArrowUp');
    unlisten();
    expect([first, document.activeElement === field(host), up.defaultPrevented, turned.mock.calls.length]).toEqual(['The Mire12', true, true, 0]);
  });

  it('clears its text on Escape, back to the list as its folds leave it, and on the next gives the focus back to the pages, the key going no further', () => {
    const { host } = mounted();
    const beyond = vi.fn();
    document.addEventListener('keydown', beyond);
    type(host, 'crypt');
    press(field(host), 'Escape');
    const first = [field(host).value, document.activeElement === field(host), rows(host).length];
    press(field(host), 'Escape');
    document.removeEventListener('keydown', beyond);
    expect([first, document.activeElement?.className, beyond.mock.calls.length]).toEqual([['', true, 2], 'asi-book-spread', 0]);
  });

  it('leaves the page keys to the field: Space, the arrows, Home and End move its caret and turn no page', () => {
    const { host, keys } = mounted();
    const turned = vi.fn();
    keys.use(turned);
    const unlisten = listenScanKeys(host, keys);
    type(host, 'the');
    const keysInField = [' ', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageDown'].map((key) => press(field(host), key).defaultPrevented);
    const fromPages = press(host.querySelector('.asi-book-spread') ?? host, 'ArrowRight').defaultPrevented;
    unlisten();
    expect([keysInField, turned.mock.calls.length, fromPages]).toEqual([[false, false, false, false, false, false], 1, true]);
  });
});
