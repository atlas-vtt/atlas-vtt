// @vitest-environment jsdom
import React, { act, useMemo, useReducer } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../src/i18n';
import type { BookSession } from '../../src/book/BookSession';
import type { ImporterSettings } from '../../src/plugin/importerSettings';
import { PageTexts } from '../../src/read/pageTexts';
import { PlaceInbox } from '../../src/read/placeInbox';
import { parseReaderRecord, readerFile } from '../../src/read/readerRecord';
import type { ReaderRecord } from '../../src/read/readerTypes';
import { draftOf } from '../../src/scanJob/book/bookDraft';
import type { OutlineEntry } from '../../src/source/pdfTypes';
import { PanelProvider } from '../../src/ui/panel/PanelContext';
import { PagesProvider } from '../../src/ui/read/PagesContext';
import type { PageViewAction } from '../../src/ui/read/pageView';
import { ReaderView } from '../../src/ui/read/ReaderView';
import { listenScanKeys, ScanKeys } from '../../src/ui/read/scanKeys';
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
const SHA = 'f00d'.repeat(16);
const entry = (title: string, page: number, children: readonly OutlineEntry[] = []): OutlineEntry => ({ title, page, top: null, children });
const OUTLINE = [
  entry('Wilds', 3, [entry('Marsh', 3), entry('Fen', 4, [entry('Bog', 5)])]),
  entry('Caves', 8, [entry('Deeps', 10)]),
  entry('Peaks', 14, [entry('Ridge', 15)]),
];

let root: Root | null = null;
let turn: (action: PageViewAction) => void = () => undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.replaceChildren();
});

function Read(): React.JSX.Element {
  const [viewer, dispatch] = useReducer(viewerReducer, undefined, () => initialViewer(0, 'single'));
  const value = useMemo(() => ({ viewer, dispatch }), [viewer]);
  const inbox = useMemo(() => new PlaceInbox(), []);
  turn = (action) => act(() => dispatch(action));
  return React.createElement(PagesProvider, { value, children: [
    React.createElement(ReaderView, { key: 'read', inbox, compact: false, floating: false, statblocks: [] }),
    React.createElement('output', { key: 'page', 'data-page': viewer.page }),
  ] });
}

/** The Read tab of a twenty-page book, one page at a time, its side panel open on the contents; its reader record `record` where given. */
function mounted(record?: ReaderRecord): { host: HTMLElement; session: BookSession; keys: ScanKeys } {
  const draft = draftOf(bookPdf(SHA, 'Book.pdf', PAGES), [], { templateId: null, createMode: 'new', folder: 'Book' });
  const session = sessionStandIn({
    reader: memoryReader(draft.pdf, record),
    document: { info: { outline: OUTLINE, pageCount: PAGES }, pageSize: () => ({ width: 600, height: 800 }) },
    texts: new PageTexts(() => Promise.resolve([])),
  }, { state: { draft } }).session;
  const keys = new ScanKeys();
  const host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  act(() => root?.render(React.createElement(PanelProvider, { value: panelOf(session, { keys, settings: { setPageLayout: () => undefined } as unknown as ImporterSettings }), children: React.createElement(Read) })));
  return { host, session, keys };
}

const titleOf = (row: Element): string => row.querySelector('.asi-reader-side__text')?.textContent ?? '';
const rows = (host: HTMLElement): string[] => [...host.querySelectorAll('.asi-reader-side__row')].map(titleOf);
const current = (host: HTMLElement): string[] => [...host.querySelectorAll('.asi-reader-side__row[aria-current="true"]')].map(titleOf);
/** The entries whose chevron shows them open. */
const open = (host: HTMLElement): string[] => [...host.querySelectorAll('.asi-reader-side__row[aria-expanded="true"]')].map(titleOf);
const page = (host: HTMLElement): string | null | undefined => host.querySelector('output')?.getAttribute('data-page');
const goto = (to: number): void => turn({ type: 'goto', page: to, pageCount: PAGES });

function rowOf(host: HTMLElement, title: string): HTMLElement {
  const row = [...host.querySelectorAll<HTMLElement>('.asi-reader-side__row')].find((each) => titleOf(each) === title);
  if (!row) throw new Error(`no entry ${title}`);
  return row;
}

/** A press on the chevron of the entry `title`. */
function fold(host: HTMLElement, title: string): void {
  const chevron = rowOf(host, title).parentElement?.querySelector<HTMLElement>(':scope > .asi-reader-side__fold');
  if (!chevron) throw new Error(`no chevron at ${title}`);
  act(() => chevron.click());
}

function type(host: HTMLElement, text: string): void {
  const input = host.querySelector<HTMLInputElement>('.asi-reader-side__search-field');
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, text);
    input?.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

function press(target: Element, key: string): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  act(() => target.dispatchEvent(event));
  return event;
}

describe('the contents\' chapters, opened and closed', () => {
  it('stand closed, but for the entry being read and the ones above it, which open as the pages turn into them', () => {
    const { host } = mounted();
    const seen = [rows(host)];
    goto(10);
    seen.push(rows(host));
    goto(5);
    seen.push(rows(host));
    expect([...seen, open(host), current(host)]).toEqual([
      ['Wilds', 'Caves', 'Peaks'],
      ['Wilds', 'Caves', 'Deeps', 'Peaks'],
      ['Wilds', 'Marsh', 'Fen', 'Bog', 'Caves', 'Peaks'],
      ['Wilds', 'Fen'],
      ['Bog'],
    ]);
  });

  it('open and close by the chevron, which turns no page, while the name still turns to the entry\'s page', () => {
    const { host, session } = mounted();
    fold(host, 'Peaks');
    const opened = [rows(host), page(host), session.reader.store.getState().contentsOpen];
    act(() => rowOf(host, 'Peaks').click());
    const went = page(host);
    fold(host, 'Peaks');
    expect([...opened, went, rows(host), session.reader.store.getState().contentsOpen]).toEqual([
      ['Wilds', 'Caves', 'Peaks', 'Ridge'], '0', ['2:Peaks'], '14',
      // The reader at Peaks: closed by hand, it stays closed.
      ['Wilds', 'Caves', 'Peaks'], undefined,
    ]);
    expect(rowOf(host, 'Peaks').parentElement?.querySelector('.asi-reader-side__fold')?.getAttribute('aria-label')).toBe(t('reader.contents.open', { title: 'Peaks' }));
  });

  it('keep what was opened by hand as the pages turn on; one closed by hand where the reader is stays closed there, its entry marked for the one inside', () => {
    const { host } = mounted();
    goto(10);
    fold(host, 'Peaks');
    goto(5);
    const elsewhere = rows(host);
    fold(host, 'Wilds');
    const shut = [rows(host), current(host)];
    goto(4);
    const still = rows(host);
    goto(10);
    goto(5);
    expect([elsewhere, ...shut, still, rows(host)]).toEqual([
      ['Wilds', 'Marsh', 'Fen', 'Bog', 'Caves', 'Peaks', 'Ridge'],
      ['Wilds', 'Caves', 'Peaks', 'Ridge'], ['Wilds'],
      ['Wilds', 'Caves', 'Peaks', 'Ridge'],
      ['Wilds', 'Marsh', 'Fen', 'Bog', 'Caves', 'Peaks', 'Ridge'],
    ]);
  });

  it('are kept with the book: opened again, it shows what was opened by hand', () => {
    const first = mounted();
    fold(first.host, 'Caves');
    fold(first.host, 'Peaks');
    fold(first.host, 'Caves');
    const kept = parseReaderRecord(JSON.stringify(readerFile(first.session.reader.store.getState())), SHA);
    act(() => root?.unmount());
    document.body.replaceChildren();
    if (!kept) throw new Error('no record');
    const { host } = mounted(kept);
    expect([rows(host), open(host)]).toEqual([['Wilds', 'Caves', 'Peaks', 'Ridge'], ['Peaks']]);
  });

  it('show, searched, what matches inside a closed chapter with the entries above it and no chevrons, and the folds again once the search is cleared', () => {
    const { host } = mounted();
    type(host, 'bog');
    const found = [rows(host), host.querySelectorAll('.asi-reader-side__fold').length, open(host)];
    type(host, '');
    expect([...found, rows(host)]).toEqual([['Wilds', 'Fen', 'Bog'], 0, [], ['Wilds', 'Caves', 'Peaks']]);
  });

  it('open on the Right arrow and close on the Left on the row in focus, turning no page; on an entry with nothing under it the arrows turn pages', () => {
    const { host, keys } = mounted();
    const turned = vi.fn();
    keys.use(turned);
    const unlisten = listenScanKeys(host, keys);
    const caves = rowOf(host, 'Caves');
    act(() => caves.focus());
    const right = press(caves, 'ArrowRight');
    const opened = rows(host);
    const again = press(caves, 'ArrowRight');
    const leaf = press(rowOf(host, 'Deeps'), 'ArrowRight');
    const left = press(caves, 'ArrowLeft');
    const closed = rows(host);
    unlisten();
    expect([opened, closed, [right, again, left].map((each) => each.defaultPrevented), document.activeElement === caves, leaf.defaultPrevented, turned.mock.calls.length]).toEqual([
      ['Wilds', 'Caves', 'Deeps', 'Peaks'], ['Wilds', 'Caves', 'Peaks'], [true, true, true], true, true, 1,
    ]);
  });

  it('hang the entries under an open one from a hairline in the indent of each entry above them', () => {
    const { host } = mounted();
    goto(5);
    const guides = (title: string): string[] => [...(rowOf(host, title).parentElement?.querySelectorAll<HTMLElement>(':scope > .asi-reader-side__guide') ?? [])].map((each) => each.style.marginInlineStart);
    expect([guides('Wilds'), guides('Fen'), guides('Bog'), host.querySelector('.asi-reader-side__tree')?.hasAttribute('data-folds')]).toEqual([[], ['0px'], ['0px', '12px'], true]);
  });
});
