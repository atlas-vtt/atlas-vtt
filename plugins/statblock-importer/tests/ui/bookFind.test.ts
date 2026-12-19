// @vitest-environment jsdom
import type { Scope } from 'obsidian';
import React, { act, useMemo, useReducer } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { draftOf } from '../../src/scanJob/book/bookDraft';
import { BookSearchIndex } from '../../src/read/bookSearchIndex';
import { PageTexts } from '../../src/read/pageTexts';
import type { BookSession } from '../../src/book/BookSession';
import { BookFind, type FindMark } from '../../src/ui/read/BookFind';
import { PagesProvider } from '../../src/ui/read/PagesContext';
import { ReaderProvider, type PagePlace, type Reader } from '../../src/ui/read/ReaderContext';
import { IDLE } from '../../src/ui/read/readerFocus';
import { initialViewer, viewerReducer } from '../../src/ui/scan/book/viewerState';
import { PanelProvider } from '../../src/ui/panel/PanelContext';
import { panelOf } from '../support/panelStandIn';
import { registerScanKeys, ScanKeys } from '../../src/ui/read/scanKeys';
import { statblockNames } from '../../src/scanJob/scanJobTypes';
import { bookPdf, statblock } from '../scanJob/scanFixtures';
import { sessionStandIn } from '../support/sessionStandIn';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

const PAGES = 20;

/** A book of twenty pages with two statblocks, whose pages' text is `text` (the worker never gives it where none is given). */
function job(text?: (page: number) => string): BookSession {
  const draft = draftOf(bookPdf('f00d', 'Book.pdf', PAGES), [statblock(3, { name: 'Giant Owl' }), statblock(12, { name: 'Cave Bat' })], { templateId: null, createMode: 'new', folder: 'Book' });
  const layer = text ? (page: number) => Promise.resolve([{ text: text(page), x0: 0, y0: 0, x1: 0, y1: 0, words: [] }]) : () => new Promise<never>(() => undefined);
  return sessionStandIn({ document: { info: { pageCount: PAGES } }, texts: new PageTexts(layer) }, { state: { draft } }).session;
}

/** The search in a book whose viewer turns as it is told, showing the page in view and the statblock shown in the strip. */
function Book({ scanJob, keys, onMark }: { scanJob: BookSession; keys: ScanKeys; onMark?: (mark: FindMark | null) => void }): React.JSX.Element {
  const [viewer, dispatch] = useReducer(viewerReducer, undefined, () => initialViewer(0));
  const value = useMemo(() => ({ viewer, dispatch }), [viewer]);
  const statblocks = statblockNames(scanJob.extraction?.store.getState().draft?.statblocks ?? []);
  const view = React.createElement('output', { 'data-page': viewer.page, 'data-shown': viewer.shown ?? '' });
  return React.createElement(PanelProvider, { value: panelOf(scanJob, { keys }), children: React.createElement(PagesProvider, { value, children: [React.createElement(BookFind, { key: 'find', statblocks, ...(onMark ? { onMark } : {}) }), React.cloneElement(view, { key: 'view' })] }) });
}

type Binding = { readonly modifiers: readonly string[]; readonly key: string; readonly func: (event: KeyboardEvent) => unknown };

let root: Root | null = null;

function mounted(scanJob: BookSession = job(), onMark?: (mark: FindMark | null) => void): { readonly host: HTMLElement; readonly bindings: Binding[] } {
  const host = document.createElement('div');
  document.body.append(host);
  const keys = new ScanKeys();
  const bindings: Binding[] = [];
  const scope = {
    register: (modifiers: string[], key: string, func: Binding['func']): Binding => {
      const binding = { modifiers, key, func };
      bindings.push(binding);
      return binding;
    },
    unregister: (binding: Binding): void => void bindings.splice(bindings.indexOf(binding), 1),
  };
  registerScanKeys(scope as unknown as Scope, keys);
  root = createRoot(host);
  act(() => root?.render(React.createElement(Book, { scanJob, keys, ...(onMark ? { onMark } : {}) })));
  return { host, bindings };
}

function pressFind(bindings: Binding[]): unknown {
  const binding = bindings.find((each) => each.key === 'f' && each.modifiers.join() === 'Mod');
  if (!binding) throw new Error('Ctrl+F is not bound');
  let result: unknown;
  act(() => {
    result = binding.func(new KeyboardEvent('keydown', { key: 'f', ctrlKey: true }));
  });
  return result;
}

function field(host: HTMLElement): HTMLInputElement | null {
  return host.querySelector<HTMLInputElement>('.asi-book-find input');
}

function type(input: HTMLInputElement, text: string): void {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

function press(input: HTMLInputElement, key: string): void {
  act(() => {
    input.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  });
}

beforeAll(() => {
  // jsdom lays nothing out, so it has no way to scroll an element into view.
  Object.defineProperty(Element.prototype, 'scrollIntoView', { configurable: true, value: () => undefined });
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.replaceChildren();
});

describe('the book\'s search', () => {
  it('opens on Ctrl+F with the field focused, lists a statblock by part of its name, and turns to its page on Enter', () => {
    const { host, bindings } = mounted();
    expect(field(host)).toBeNull();
    expect(pressFind(bindings)).toBe(false);
    const input = field(host);
    expect(input).not.toBeNull();
    expect(document.activeElement).toBe(input);
    if (!input) return;
    type(input, 'BAT');
    expect([...host.querySelectorAll('[role="option"]')].map((option) => option.textContent)).toEqual(['Cave Batp. 13']);
    press(input, 'Enter');
    const view = host.querySelector('output');
    expect([view?.dataset.page, view?.dataset.shown]).toEqual(['12', 'statblock-12']);
    expect([field(host), host.querySelector('[role="listbox"]')]).toEqual([input, null]);
  });

  it('takes the first Escape after a pick for itself, closing, so only a second Escape reaches the book\'s panel', () => {
    const { host, bindings } = mounted();
    pressFind(bindings);
    const input = field(host);
    if (!input) throw new Error('no field');
    type(input, 'BAT');
    press(input, 'Enter');
    const escape = (target: Element): boolean => {
      const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
      act(() => { target.dispatchEvent(event); });
      return event.defaultPrevented;
    };
    expect([escape(document.activeElement ?? document.body), field(host)]).toEqual([true, null]);
    expect(escape(document.activeElement ?? document.body)).toBe(false);
  });

  it('closes on an Escape the book\'s panel hears while the focus is elsewhere in the book, and keeps it from the panel', () => {
    const { host, bindings } = mounted();
    pressFind(bindings);
    const escape = bindings.find((each) => each.key === 'Escape');
    let passed: unknown;
    act(() => {
      passed = escape?.func(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect([passed, field(host), bindings.some((each) => each.key === 'Escape')]).toEqual([false, null, false]);
  });

  it('offers the page a number names, moves through its hits with the arrow keys, and closes on Escape', () => {
    const { host, bindings } = mounted();
    pressFind(bindings);
    const input = field(host);
    if (!input) throw new Error('no field');
    type(input, '4');
    expect([...host.querySelectorAll('[role="option"]')].map((option) => option.textContent)).toEqual(['Go to page 4']);
    type(input, 'a');
    expect(host.querySelector('[aria-selected="true"]')?.textContent).toBe('Giant Owlp. 4');
    press(input, 'ArrowDown');
    expect(host.querySelector('[aria-selected="true"]')?.textContent).toBe('Cave Batp. 13');
    press(input, 'ArrowDown');
    expect(host.querySelector('[aria-selected="true"]')?.textContent).toBe('Giant Owlp. 4');
    press(input, 'Escape');
    expect(field(host)).toBeNull();
    expect(host.querySelector('output')?.dataset.page).toBe('0');
  });

  it('in Read, marks what it finds and goes from hit to hit on Enter, back on Shift+Enter, with the field open', async () => {
    const marks: (FindMark | null)[] = [];
    const { host, bindings } = mounted(job((page) => (page === 2 || page === 7 ? 'Open the old gate at night' : 'Nothing here')), (mark) => marks.push(mark));
    pressFind(bindings);
    const input = field(host);
    if (!input) throw new Error('no field');
    type(input, 'gate');
    // The pages' text is searched once the query has stood a moment.
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 400)));
    expect(marks.at(-1)).toEqual({ query: 'gate', hit: null });
    press(input, 'Enter');
    expect([host.querySelector('output')?.dataset.page, marks.at(-1)?.hit?.page]).toEqual(['2', 2]);
    press(input, 'Enter');
    expect([host.querySelector('output')?.dataset.page, marks.at(-1)?.hit?.page]).toEqual(['7', 7]);
    const shift = (): void => act(() => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true, cancelable: true }));
    });
    shift();
    expect(host.querySelector('output')?.dataset.page).toBe('2');
    expect(field(host)).not.toBeNull();
    press(input, 'Escape');
    expect(marks.at(-1)).toBeNull();
  });

  it('goes to the first hit on an Enter pressed before the pages\' text has given any, as the hit comes', async () => {
    const marks: (FindMark | null)[] = [];
    const { host, bindings } = mounted(job((page) => (page === 5 ? 'Open the old gate at night' : 'Nothing here')), (mark) => marks.push(mark));
    pressFind(bindings);
    const input = field(host);
    if (!input) throw new Error('no field');
    type(input, 'gate');
    press(input, 'Enter');
    expect(host.querySelector('output')?.dataset.page).not.toBe('5');
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 400)));
    expect([host.querySelector('output')?.dataset.page, marks.at(-1)?.hit?.page]).toEqual(['5', 5]);
  });

  it('puts its list away after a pick, so the page shows, and brings it back with the query kept', async () => {
    const marks: (FindMark | null)[] = [];
    const read = mounted(job((page) => (page === 2 ? 'Open the old gate at night' : 'Nothing here')), (mark) => marks.push(mark));
    pressFind(read.bindings);
    const input = field(read.host);
    if (!input) throw new Error('no field');
    type(input, 'gate');
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 400)));
    act(() => read.host.querySelector<HTMLElement>('[role="option"]')?.click());
    // Read keeps the field and its marks, but not the list over the page.
    expect([read.host.querySelector('output')?.dataset.page, marks.at(-1)?.hit?.page]).toEqual(['2', 2]);
    expect([field(read.host) === input, read.host.querySelector('[role="listbox"]'), input.getAttribute('aria-expanded')]).toEqual([true, null, 'false']);
    press(input, 'ArrowDown');
    expect(read.host.querySelector('[role="listbox"]')).not.toBeNull();
    act(() => root?.unmount());

    const extract = mounted();
    pressFind(extract.bindings);
    const first = field(extract.host);
    if (!first) throw new Error('no field');
    type(first, 'owl');
    act(() => extract.host.querySelector<HTMLElement>('[role="option"]')?.click());
    expect([extract.host.querySelector('output')?.dataset.page, field(extract.host), extract.host.querySelector('[role="listbox"]')]).toEqual(['3', first, null]);
    press(first, 'Escape');
    pressFind(extract.bindings);
    expect([field(extract.host)?.value, [...extract.host.querySelectorAll('[role="option"]')].map((option) => option.textContent)]).toEqual(['owl', ['Giant Owlp. 4']]);
  });

  it('lists contents and headings ahead of running-text hits and scrolls and flashes a picked heading in Read', async () => {
    const places: PagePlace[] = [];
    const index = new BookSearchIndex({
      sha256: 'abc',
      pageCount: 5,
      mayExtract: true,
      indexPages: async (pages) => ({
        pages: pages.map((page) => ({
          page,
          data: {
            height: 792,
            lines: page === 3
              ? [
                  { text: 'Amber Lantern', size: 18, bold: true, rect: [54, 120, 220, 138] as const, block: 0 },
                  { text: 'Ordinary running body text describing the cave in detail.', size: 10, bold: false, rect: [54, 150, 320, 160] as const, block: 1 },
                ]
              : [
                  { text: 'Someone carried a lantern down the narrow passage.', size: 10, bold: false, rect: [54, 100, 320, 110] as const, block: 0 },
                ],
          },
        })),
      }),
    });
    const scanJob = sessionStandIn({
      document: { info: { pageCount: 5, outline: [{ title: 'Lantern Lore', page: 4, top: 80, children: [] }] } },
      searchIndex: index,
    }, { extracted: false }).session;
    const readerValue: Reader = {
      focus: IDLE,
      dispatchFocus: () => undefined,
      mark: null,
      go: (place) => places.push(place),
      link: () => null,
    };
    const host = document.createElement('div');
    document.body.append(host);
    const keys = new ScanKeys();
    const bindings: Binding[] = [];
    const scope = {
      register: (modifiers: string[], key: string, func: Binding['func']): Binding => {
        const binding = { modifiers, key, func };
        bindings.push(binding);
        return binding;
      },
      unregister: (binding: Binding): void => void bindings.splice(bindings.indexOf(binding), 1),
    };
    registerScanKeys(scope as unknown as Scope, keys);
    root = createRoot(host);
    await act(async () => {
      root?.render(
        React.createElement(ReaderProvider, {
          value: readerValue,
          children: React.createElement(Book, { scanJob, keys }),
        }),
      );
      await new Promise<void>((resolve) => setTimeout(resolve, 40));
    });
    pressFind(bindings);
    const input = field(host);
    if (!input) throw new Error('no field');
    type(input, 'lantern');
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 300)));
    const options = [...host.querySelectorAll<HTMLElement>('[role="option"]')];
    expect(options.slice(0, 3).map((option) => [option.dataset.kind, option.textContent])).toEqual([
      ['contents', 'Lantern Lorep. 5'],
      ['heading', 'Amber Lanternp. 4'],
      ['text', 'Someone carried a lantern down the narrow passage.p. 1'],
    ]);
    act(() => options[1]?.click());
    expect(places).toEqual([{ page: 3, top: 120, focus: { type: 'flash', page: 3, rects: [[54, 120, 220, 138]] } }]);
    act(() => {
      root?.unmount();
      root = null;
      index.dispose();
    });
  });
});
