import type { Scope } from 'obsidian';
import React, { act, useMemo, useReducer } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { BookSession } from '../../src/book/BookSession';
import { BookReader } from '../../src/read/BookReader';
import { BookSearchIndex } from '../../src/read/bookSearchIndex';
import { newReaderRecord } from '../../src/read/readerRecord';
import type { Highlight } from '../../src/read/readerTypes';
import type { RawIndexPage } from '../../src/read/headingDetect';
import type { OutlineEntry } from '../../src/source/pdfTypes';
import { PanelProvider } from '../../src/ui/panel/PanelContext';
import { BookFind, type FindMark } from '../../src/ui/read/BookFind';
import { PagesProvider } from '../../src/ui/read/PagesContext';
import { ReaderProvider, type PagePlace, type Reader } from '../../src/ui/read/ReaderContext';
import { IDLE } from '../../src/ui/read/readerFocus';
import { registerScanKeys, ScanKeys } from '../../src/ui/read/scanKeys';
import { initialViewer, viewerReducer } from '../../src/ui/scan/book/viewerState';
import type { StatblockName } from '../../src/read/bookSearch';
import type { PageLayout } from '../../src/read/spreads';
import { panelOf } from './panelStandIn';
import { sessionStandIn } from './sessionStandIn';

/**
 * The book's search on its own, for jsdom tests: the real field, list and hook over a real search index that is
 * filled from invented pages, in Read (a reader that records where it was told to go and what to mark) or without one.
 */

/** A page's lines; one that starts with `# ` is set as a heading. */
export type PageText = readonly string[];

function rawPage(lines: PageText): RawIndexPage {
  return {
    height: 792,
    lines: lines.map((line, at) => {
      const heading = line.startsWith('# ');
      return { text: heading ? line.slice(2) : line, size: heading ? 18 : 10, bold: heading, rect: [54, 100 + at * 20, 320, 112 + at * 20] as const, block: at };
    }),
  };
}

export interface FindBook {
  readonly session: BookSession;
  readonly index: BookSearchIndex;
  /** Lets the index read the pages it was held at (`hold`). */
  readonly release: () => void;
}

/**
 * A book whose pages' lines are `pages`. `hold` stops the index once that many pages were read, until `release`;
 * `restricted` is a book whose text may not be copied; pages with no line make a scanned book; `highlights` are those its
 * reader record holds; `fields` are more of the session the search reads (the shelf of all books, the book's hash).
 */
export function findBook(pages: readonly PageText[], { outline = [], hold = Infinity, restricted = false, highlights = [], fields = {} }: { outline?: readonly OutlineEntry[]; hold?: number; restricted?: boolean; highlights?: readonly Highlight[]; fields?: Record<string, unknown> } = {}): FindBook {
  let read = 0;
  let release: () => void = () => undefined;
  const gate = new Promise<void>((done) => {
    release = done;
  });
  const index = new BookSearchIndex({
    sha256: 'abc',
    pageCount: pages.length,
    mayExtract: !restricted,
    indexPages: async (asked) => {
      if (read >= hold) await gate;
      read += asked.length;
      return { pages: asked.map((page) => ({ page, data: rawPage(pages[page] ?? []) })) };
    },
  });
  const pdf = { sha256: 'abc', fileName: 'Book.pdf', pageCount: pages.length, vaultPath: null, byteLength: null, firstPage: null };
  const reader = new BookReader({ ...newReaderRecord(pdf), highlights }, { files: { write: () => Promise.resolve(), remove: () => Promise.resolve() }, page: () => Promise.reject(new Error('No page is read here.')) });
  const { session } = sessionStandIn({ document: { info: { pageCount: pages.length, outline } }, searchIndex: index, reader, ...fields }, { extracted: false });
  return { session, index, release };
}

/** `line`'s text with each word a search set apart in it in brackets. */
export function bracketed(line: Element | null): string {
  const copy = line?.cloneNode(true) as Element | undefined;
  for (const mark of copy?.querySelectorAll('mark') ?? []) mark.replaceWith(`[${mark.textContent ?? ''}]`);
  return copy?.textContent ?? '';
}

type Binding = { readonly modifiers: readonly string[]; readonly key: string; readonly func: (event: KeyboardEvent) => unknown };

export interface FindStage {
  readonly host: HTMLElement;
  /** Where the reader was told to go, in order (Read alone). */
  readonly places: PagePlace[];
  /** What the pages were told to mark, in order (Read alone). */
  readonly marks: (FindMark | null)[];
  readonly field: () => HTMLInputElement | null;
  /** Ctrl+F as Obsidian hands it to the book's scope: what the binding returned. */
  readonly pressFind: () => unknown;
  /** A plain letter as Obsidian hands it to the book's scope from the pages: what the binding returned. */
  readonly pressLetter: (key: string) => unknown;
  /** The pages the search is held to, as its field names them; `null` while it searches the whole book. */
  readonly held: () => string | null;
  /** Escape as the book's panel hears it; `undefined` where the book does not listen for it. */
  readonly panelEscape: () => unknown;
  readonly type: (text: string) => void;
  /** A key pressed in the field: whether the field took it. */
  readonly press: (key: string, shift?: boolean) => boolean;
  /** The pointer over the result whose text holds `text`, at the place `x`, `y` of the window. */
  readonly point: (text: string, x: number, y: number) => void;
  /**
   * The list's rows in view, each as its kind and its parts' text; a line of the text as the words set apart in it; a
   * note as its line with each word set apart in brackets, what its highlight is listed by, and its page.
   */
  readonly rows: () => string[][];
  readonly current: () => string | null;
  readonly count: () => string | null;
  readonly note: () => string | null;
  readonly viewer: () => { readonly page: string | undefined; readonly shown: string | undefined };
  readonly wait: (ms?: number) => Promise<void>;
  /** Waits until `check` holds, a few seconds at most: a machine under load reads and searches a book later. */
  readonly until: (check: () => boolean) => Promise<void>;
  readonly unmount: () => void;
}

function Book({ session, keys, statblocks, onMark, page, layout }: { session: BookSession; keys: ScanKeys; statblocks: readonly StatblockName[] | null; onMark?: (mark: FindMark | null) => void; page: number; layout: PageLayout }): React.JSX.Element {
  const [viewer, dispatch] = useReducer(viewerReducer, undefined, () => initialViewer(page, layout));
  const value = useMemo(() => ({ viewer, dispatch }), [viewer]);
  return React.createElement(PanelProvider, {
    value: panelOf(session, { keys }),
    children: React.createElement(PagesProvider, {
      value,
      children: [
        React.createElement(BookFind, { key: 'find', statblocks, ...(onMark ? { onMark } : {}) }),
        React.createElement('output', { key: 'view', 'data-page': viewer.page, 'data-shown': viewer.shown ?? '' }),
        React.createElement('button', { key: 'else', type: 'button', className: 'elsewhere' }),
      ],
    }),
  });
}

/** The search mounted for `session`: in Read where `read`, with `statblocks` to find by name (`null`: none are ever read), the book open at `page` in `layout`. */
export function mountFind(session: BookSession, { read = false, statblocks = null, page = 0, layout = 'spread' }: { read?: boolean; statblocks?: readonly StatblockName[] | null; page?: number; layout?: PageLayout } = {}): FindStage {
  Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);
  // jsdom lays nothing out, so it has no way to scroll an element.
  if (!('scrollTo' in Element.prototype)) Object.defineProperty(Element.prototype, 'scrollTo', { configurable: true, value: () => undefined });
  const host = document.body.appendChild(document.createElement('div'));
  const keys = new ScanKeys();
  const bindings: Binding[] = [];
  registerScanKeys({
    register: (modifiers: string[], key: string, func: Binding['func']): Binding => {
      const binding = { modifiers, key, func };
      bindings.push(binding);
      return binding;
    },
    unregister: (binding: Binding): void => void bindings.splice(bindings.indexOf(binding), 1),
  } as unknown as Scope, keys);
  const places: PagePlace[] = [];
  const marks: (FindMark | null)[] = [];
  const reader: Reader = { focus: IDLE, dispatchFocus: () => undefined, mark: null, go: (place) => void places.push(place), link: () => null };
  const book = React.createElement(Book, { session, keys, statblocks, page, layout, ...(read ? { onMark: (mark: FindMark | null) => void marks.push(mark) } : {}) });
  const root: Root = createRoot(host);
  act(() => root.render(read ? React.createElement(ReaderProvider, { value: reader, children: book }) : book));
  const field = (): HTMLInputElement | null => host.querySelector<HTMLInputElement>('.asi-book-find input');
  const bound = (key: string, modifiers = ''): Binding | undefined => bindings.find((each) => each.key === key && each.modifiers.join() === modifiers);
  const run = (binding: Binding | undefined, event: KeyboardEvent): unknown => {
    let result: unknown;
    act(() => {
      result = binding?.func(event);
    });
    return result;
  };
  const wait = (ms = 300): Promise<void> => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  return {
    host, places, marks, field,
    pressFind: () => run(bound('f', 'Mod'), new KeyboardEvent('keydown', { key: 'f', ctrlKey: true })),
    pressLetter: (key) => {
      const event = new KeyboardEvent('keydown', { key });
      Object.defineProperty(event, 'target', { value: host.querySelector('output') });
      return run(bound(key), event);
    },
    held: () => host.querySelector('.asi-book-find__held')?.textContent ?? null,
    panelEscape: () => run(bound('Escape'), new KeyboardEvent('keydown', { key: 'Escape' })),
    type: (text) => act(() => {
      const input = field();
      if (!input) throw new Error('The search is closed.');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, text);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }),
    press: (key, shift = false) => {
      const event = new KeyboardEvent('keydown', { key, shiftKey: shift, bubbles: true, cancelable: true });
      act(() => void (field() ?? document.body).dispatchEvent(event));
      return event.defaultPrevented;
    },
    point: (text, x, y) => {
      const row = [...host.querySelectorAll<HTMLElement>('[role="option"]')].find((each) => each.textContent?.includes(text));
      if (!row) throw new Error(`no result with ${text}`);
      act(() => void row.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: x, clientY: y })));
    },
    rows: () => [...host.querySelectorAll<HTMLElement>('.asi-book-find__row')]
      .sort((a, b) => Number(a.dataset.index) - Number(b.dataset.index))
      .map((row) => {
        if (row.dataset.kind === 'text') return ['text', ...[...row.querySelectorAll('mark')].map((mark) => mark.textContent ?? '')];
        if (row.dataset.kind === 'note') return ['note', bracketed(row.querySelector('.asi-book-find__line')), row.querySelector('.asi-book-find__passage')?.textContent ?? '', row.querySelector('.asi-book-find__page')?.textContent ?? ''];
        const kind = row.classList.contains('asi-book-find__section') ? 'section' : row.classList.contains('asi-book-find__group') ? 'page' : row.dataset.kind ?? '';
        return [kind, ...[...row.children].map((part) => part.textContent ?? '')];
      }),
    current: () => host.querySelector('[role="option"][aria-selected="true"]')?.textContent ?? null,
    count: () => host.querySelector('.asi-book-find__count')?.textContent ?? null,
    note: () => host.querySelector('.asi-book-find__note')?.textContent ?? null,
    viewer: () => {
      const view = host.querySelector('output');
      return { page: view?.dataset.page, shown: view?.dataset.shown };
    },
    wait,
    until: async (check) => {
      for (let tries = 0; tries < 100 && !check(); tries++) await wait(50);
    },
    unmount: () => {
      act(() => root.unmount());
      host.remove();
    },
  };
}
