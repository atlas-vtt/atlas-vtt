// @vitest-environment jsdom
import React, { act, useMemo, useReducer } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { draftOf } from '../../src/scanJob/book/bookDraft';
import type { BookReader } from '../../src/read/BookReader';
import { BookmarkButtons, BookmarkList } from '../../src/ui/read/BookmarkButtons';
import { PagesProvider } from '../../src/ui/read/PagesContext';
import { initialViewer, viewerReducer, type ViewerAction } from '../../src/ui/scan/book/viewerState';
import { PanelProvider } from '../../src/ui/panel/PanelContext';
import { panelOf } from '../support/panelStandIn';
import { bookOver, type BookOver } from '../scanJob/scanBookSupport';
import { statblockNames } from '../../src/scanJob/scanJobTypes';
import { bookPdf, statblock } from '../scanJob/scanFixtures';
import { memoryReader } from '../read/readerFixtures';
import { sessionStandIn } from '../support/sessionStandIn';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

let root: Root | null = null;
let turn: React.Dispatch<ViewerAction> = () => undefined;

/** The bookmark buttons of a book open on page 4, the right page of the spread 3–4, whose viewer the test turns, and the list Read's side panel keeps standing. */
function Bar({ over, reader }: { over: BookOver; reader: BookReader }): React.JSX.Element {
  const [viewer, dispatch] = useReducer(viewerReducer, undefined, () => initialViewer(4));
  turn = dispatch;
  const value = useMemo(() => ({ viewer, dispatch }), [viewer]);
  const scanJob = useMemo(() => sessionStandIn({ reader, document: { info: { pageCount: 12 } } }, { store: over.store, extraction: { book: over.book } }).session, [over, reader]);
  const view = React.createElement('output', { key: 'view', 'data-page': viewer.page });
  const statblocks = statblockNames(over.store.getState().draft?.statblocks ?? []);
  const standing = React.createElement(BookmarkList, { key: 'side', statblocks, className: 'asi-reader-side__marks' });
  return React.createElement(PanelProvider, { value: panelOf(scanJob), children: React.createElement(PagesProvider, { value, children: [React.createElement(BookmarkButtons, { key: 'marks', statblocks }), standing, view] }) });
}

function mounted(): { readonly host: HTMLElement; readonly reader: BookReader } {
  const draft = draftOf(bookPdf('f00d', 'Book.pdf', 12), [statblock(3, { name: 'Cave Bat' })], { templateId: null, createMode: 'new', folder: 'Book' });
  const over = bookOver(draft);
  const reader = memoryReader(draft.pdf);
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root?.render(React.createElement(Bar, { over, reader })));
  return { host, reader };
}

function click(element: Element | null | undefined): void {
  if (!(element instanceof HTMLElement)) throw new Error('nothing to click');
  act(() => element.click());
}

/** The field a bookmark's name is typed into, where one is being named. */
function field(scope: ParentNode): HTMLInputElement | null {
  return scope.querySelector<HTMLInputElement>('.asi-book-marks__input');
}

function type(input: HTMLInputElement | null, text: string): void {
  if (!input) throw new Error('no name is being typed');
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

function key(input: HTMLInputElement | null, name: string): KeyboardEvent {
  if (!input) throw new Error('no name is being typed');
  const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true });
  act(() => void input.dispatchEvent(event));
  return event;
}

/** A menu as Atlas's asset manager and a screen reader take it: open over the page, Escape its own. */
const OPEN_MENU = '[role="menu"], [role="menuitem"]';

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.replaceChildren();
});

describe('the book\'s bookmark buttons', () => {
  it('mark the page in view and take the mark off again, the button pressed while it is marked', () => {
    const { host, reader } = mounted();
    const toggle = host.querySelector('.asi-book-marks__toggle');
    expect(toggle?.getAttribute('aria-pressed')).toBe('false');
    click(toggle);
    expect(reader.store.getState().bookmarks).toEqual([3]);
    expect(toggle?.getAttribute('aria-pressed')).toBe('true');
    expect(toggle?.getAttribute('aria-label')).toBe('Remove the bookmark of this page');
    click(toggle);
    expect(reader.store.getState().bookmarks).toEqual([]);
    expect(toggle?.getAttribute('aria-pressed')).toBe('false');
  });

  it('keep one bookmark for a spread, on its first page, whichever of its pages the viewer was turned to', () => {
    const { host, reader } = mounted();
    const toggle = host.querySelector('.asi-book-marks__toggle');
    click(toggle);
    expect(reader.store.getState().bookmarks).toEqual([3]);
    act(() => turn({ type: 'goto', page: 3, pageCount: 12 }));
    expect(toggle?.getAttribute('aria-pressed')).toBe('true');
    act(() => reader.edit({ type: 'toggleBookmark', page: 3 }));
    act(() => reader.edit({ type: 'toggleBookmark', page: 4 }));
    expect(toggle?.getAttribute('aria-pressed')).toBe('true');
    click(toggle);
    expect(reader.store.getState().bookmarks).toEqual([]);
  });

  it('list the bookmarks in page order, turn to one picked, and take one off by its own button', () => {
    const { host, reader } = mounted();
    click(host.querySelector('.asi-book-marks__toggle'));
    act(() => turn({ type: 'goto', page: 9, pageCount: 12 }));
    click(host.querySelector('.asi-book-marks__toggle'));
    const bar = host.querySelector('.asi-book-marks')!;
    key(field(bar), 'Escape');
    expect([...bar.querySelectorAll('.asi-book-marks__go')].map((row) => row.textContent)).toEqual(['p. 4· Cave Bat', 'p. 10']);
    click(bar.querySelector('.asi-book-marks__go'));
    expect(host.querySelector('output')?.dataset.page).toBe('3');
    expect(bar.querySelector('.asi-book-marks__list')).toBeNull();
    click(bar.querySelector('.asi-book-marks__open'));
    click(bar.querySelectorAll('.asi-book-marks__remove')[1]);
    expect(reader.store.getState().bookmarks).toEqual([3]);
  });

  it('open their list on a page newly marked with its name to type, which Enter keeps', () => {
    const { host, reader } = mounted();
    const bar = host.querySelector('.asi-book-marks')!;
    expect(bar.querySelector('.asi-book-marks__list')).toBeNull();
    click(bar.querySelector('.asi-book-marks__toggle'));
    const input = field(bar);
    expect([input?.value, input?.getAttribute('aria-label'), input?.maxLength, bar.ownerDocument.activeElement === input]).toEqual(['', 'Name of the bookmark', 120, true]);
    type(input, '  The bats\'  cave ');
    key(field(bar), 'Enter');
    expect(reader.store.getState().bookmarkNames).toEqual({ 3: 'The bats\' cave' });
    expect([field(bar), bar.querySelector('.asi-book-marks__go')?.textContent]).toEqual([null, 'p. 4· The bats\' cave']);
    expect(bar.ownerDocument.activeElement).toBe(bar.querySelector('.asi-book-marks__go'));
  });

  it('keep the name typed when the field is left, give it up on Escape without closing their list, and name nothing on taking a mark off', () => {
    const { host, reader } = mounted();
    const bar = host.querySelector('.asi-book-marks')!;
    click(bar.querySelector('.asi-book-marks__toggle'));
    type(field(bar), 'Given up');
    const escape = key(field(bar), 'Escape');
    expect([escape.defaultPrevented, reader.store.getState().bookmarkNames, field(bar), bar.querySelector('.asi-book-marks__list') !== null]).toEqual([true, {}, null, true]);
    click(bar.querySelector('.asi-book-marks__open'));
    click(bar.querySelector('.asi-book-marks__open'));
    expect([bar.querySelector('.asi-book-marks__list') !== null, field(bar)]).toEqual([true, null]);
    click(bar.querySelector('[aria-label="Rename bookmark"]'));
    type(field(bar), 'Left');
    act(() => field(bar)?.blur());
    expect([reader.store.getState().bookmarkNames, field(bar), bar.ownerDocument.activeElement === bar.querySelector('.asi-book-marks__go')]).toEqual([{ 3: 'Left' }, null, false]);
    click(bar.querySelector('.asi-book-marks__toggle'));
    expect([reader.store.getState().bookmarks, reader.store.getState().bookmarkNames, field(bar)]).toEqual([[], {}, null]);
  });

  it('rename a bookmark from its row with the name it has, and an emptied name gives the statblock\'s back', () => {
    const { host, reader } = mounted();
    const standing = host.querySelector('.asi-reader-side__marks')!;
    click(host.querySelector('.asi-book-marks__toggle'));
    key(field(host.querySelector('.asi-book-marks')!), 'Enter');
    act(() => reader.edit({ type: 'nameBookmark', page: 3, name: 'Roost' }));
    click(standing.querySelector('[aria-label="Rename bookmark"]'));
    expect([field(standing)?.value, standing.querySelector('[aria-label="Rename bookmark"]')]).toEqual(['Roost', null]);
    type(field(standing), '');
    key(field(standing), 'Enter');
    expect([reader.store.getState().bookmarkNames, standing.querySelector('.asi-book-marks__go')?.textContent]).toEqual([{}, 'p. 4· Cave Bat']);
  });

  it('are a list of the bookmarks wherever they stand, which nothing takes for an open menu, and the bar\'s button says it shows that list', () => {
    const { host } = mounted();
    const standing = host.querySelector('.asi-reader-side__marks')!;
    expect([standing.querySelector('ul'), host.querySelector(OPEN_MENU)]).toEqual([null, null]);
    click(host.querySelector('.asi-book-marks__toggle'));
    expect([...standing.querySelectorAll('ul[aria-label="Bookmarks"] > li')].map((row) => row.querySelector('button')?.textContent)).toEqual(['p. 4· Cave Bat']);
    const open = host.querySelector('.asi-book-marks__open')!;
    const shown = document.getElementById(open.getAttribute('aria-controls') ?? '');
    expect([open.getAttribute('aria-expanded'), open.getAttribute('aria-haspopup'), shown?.querySelectorAll('ul > li').length]).toEqual(['true', null, 1]);
    expect(host.querySelector(OPEN_MENU)).toBeNull();
    click(open);
    expect([open.getAttribute('aria-expanded'), open.getAttribute('aria-controls')]).toEqual(['false', null]);
  });
});
