// @vitest-environment jsdom
import React, { act, useMemo, useReducer } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../src/i18n';
import { PlaceInbox } from '../../src/read/placeInbox';
import { PageTexts } from '../../src/read/pageTexts';
import { draftOf } from '../../src/scanJob/book/bookDraft';
import type { BookSession } from '../../src/book/BookSession';
import { PanelProvider } from '../../src/ui/panel/PanelContext';
import { PagesProvider } from '../../src/ui/read/PagesContext';
import { ReaderView } from '../../src/ui/read/ReaderView';
import { initialViewer, viewerReducer } from '../../src/ui/scan/book/viewerState';
import { bookPdf } from '../scanJob/scanFixtures';
import { panelOf } from '../support/panelStandIn';
import { sessionStandIn } from '../support/sessionStandIn';
import { memoryReader } from './readerFixtures';

// The pages are where a press on a note leads; what they draw counts for nothing here.
vi.mock('../../src/ui/read/SpreadView', () => ({
  SpreadView: (): React.JSX.Element => React.createElement('div', { className: 'asi-book-spread', tabIndex: -1 }),
}));

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

const FAR = `${'The barrow is cold and the wind howls. '.repeat(6)}Only the ferryman knows the way across.`;

let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.replaceChildren();
  vi.restoreAllMocks();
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

/** A twenty-page book with a highlight on page 10 holding `note` and one on page 3 holding none, its highlights listed. */
function mounted(note: string): { host: HTMLElement; job: BookSession } {
  const draft = draftOf(bookPdf('f00d', 'Book.pdf', 20), [], { templateId: null, createMode: 'new', folder: 'Book' });
  const job = sessionStandIn({
    reader: memoryReader(draft.pdf),
    document: { info: { outline: [], pageCount: 20 }, pageSize: () => ({ width: 600, height: 800 }) },
    texts: new PageTexts(() => Promise.resolve([])),
  }, { state: { draft } }).session;
  job.reader.edit({ type: 'highlight', highlight: { id: 'h1', page: 9, rects: [[10, 10, 90, 20]], text: 'The wight wakes at dusk', color: 'yellow', createdAt: 1, note } });
  job.reader.edit({ type: 'highlight', highlight: { id: 'h2', page: 2, rects: [[10, 10, 90, 20]], text: 'Bog lights', color: 'blue', createdAt: 2 } });
  const host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  act(() => root?.render(React.createElement(PanelProvider, { value: panelOf(job), children: React.createElement(Read) })));
  act(() => [...host.querySelectorAll<HTMLElement>('.asi-reader-side [role="radio"]')].find((each) => each.textContent === t('reader.side.highlights'))?.click());
  return { host, job };
}

function type(host: HTMLElement, text: string): void {
  const input = host.querySelector<HTMLInputElement>('.asi-reader-side__search-field');
  if (!input) throw new Error('no search');
  act(() => {
    Reflect.get(Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value') ?? {}, 'set')?.call(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

/** Each highlight's text in the list, with its note's as shown under it, if any. */
const listed = (host: HTMLElement): (readonly [string, string | null])[] => [...host.querySelectorAll('.asi-reader-side__highlight')].map((row) => [
  row.querySelector('.asi-reader-side__text')?.textContent ?? '',
  row.querySelector('.asi-reader-side__note-text')?.textContent ?? null,
]);
const marked = (host: HTMLElement): string[] => [...host.querySelectorAll('.asi-reader-side__note .asi-side-match')].map((each) => each.textContent ?? '');
const toggle = (host: HTMLElement): HTMLElement | null => host.querySelector('.asi-reader-side__note-more');
/** Whether the note shows all its lines, unclamped. */
const opened = (host: HTMLElement): boolean => host.querySelector('.asi-reader-side__note-text')?.hasAttribute('data-open') ?? false;

describe('a highlight\'s note in the side list', () => {
  it('shows under its highlight alone, as words without the marks of its Markdown, and no sign beside the name', () => {
    const { host } = mounted('## Barrow\n- the **ferryman** lies');
    expect([listed(host), host.querySelectorAll('.asi-reader-side__highlight .asi-reader-side__row svg').length, toggle(host)]).toEqual([
      [['Bog lights', null], ['The wight wakes at dusk', 'Barrow\n• the ferryman lies']], 0, null,
    ]);
  });

  it('finds a highlight by a word only its note holds, and sets that word apart in the note', () => {
    const { host } = mounted('## Barrow\n- the **ferryman** lies');
    type(host, 'FERRYMAN');
    expect([listed(host), marked(host), toggle(host)]).toEqual([[['The wight wakes at dusk', 'Barrow\n• the ferryman lies']], ['ferryman'], null]);
  });

  it('shows a match past its first lines without a press, all of it with Less, then from a few words before it until More', () => {
    const { host } = mounted(FAR);
    type(host, 'ferryman');
    const found = [listed(host)[0]?.[1], marked(host), opened(host), toggle(host)?.textContent, toggle(host)?.getAttribute('aria-expanded')];
    act(() => toggle(host)?.click());
    const cut = listed(host)[0]?.[1] ?? '';
    const closed = [cut.startsWith('…'), cut.endsWith('Only the ferryman knows the way across.'), opened(host), toggle(host)?.textContent];
    act(() => toggle(host)?.click());
    expect([found, closed, [listed(host)[0]?.[1], opened(host)]]).toEqual([
      [FAR, ['ferryman'], true, t('reader.note.less'), 'true'],
      [true, true, false, t('reader.note.more')],
      [FAR, true],
    ]);
  });

  it('shows the sentence a search found on the note\'s fifth line, set apart as one, without marking letters inside words', () => {
    const note = 'I write this down.\nIt is a pain.\nThe barrow is cold.\nThe wind howls.\nI really like this note taking, it keeps the book close.';
    const { host } = mounted(note);
    type(host, 'i really like this note taking');
    expect([listed(host), marked(host), opened(host), toggle(host)?.textContent]).toEqual([
      [['The wight wakes at dusk', note]], ['I really like this note taking'], true, t('reader.note.less'),
    ]);
  });

  it('gives back the user\'s own More or Less as the search clears', () => {
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(function (this: HTMLElement) {
      return this.classList.contains('asi-reader-side__note-text') ? 90 : 0;
    });
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) {
      return this.classList.contains('asi-reader-side__note-text') ? 50 : 0;
    });
    const { host } = mounted(FAR);
    const before = opened(host);
    type(host, 'ferryman');
    const searching = opened(host);
    type(host, '');
    const cleared = opened(host);
    act(() => toggle(host)?.click());
    type(host, 'ferryman');
    act(() => toggle(host)?.click());
    const closedInSearch = opened(host);
    type(host, '');
    expect([before, searching, cleared, closedInSearch, opened(host)]).toEqual([false, true, false, false, true]);
  });

  it('offers More where its lines run past the few it shows, and nothing where they fit', () => {
    const shortHost = mounted('Cold.').host;
    const fits = toggle(shortHost);
    act(() => root?.unmount());
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(function (this: HTMLElement) {
      return this.classList.contains('asi-reader-side__note-text') ? 90 : 0;
    });
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) {
      return this.classList.contains('asi-reader-side__note-text') ? 50 : 0;
    });
    const { host } = mounted(FAR);
    expect([fits, toggle(host)?.textContent, listed(host)[1]?.[1]]).toEqual([null, t('reader.note.more'), FAR]);
  });

  it('turns to its highlight\'s page when pressed, as its highlight\'s row does', () => {
    const { host } = mounted('The ferryman.');
    const before = host.querySelector('output')?.getAttribute('data-page');
    act(() => host.querySelector<HTMLElement>('.asi-reader-side__note-go')?.click());
    expect([before, host.querySelector('output')?.getAttribute('data-page')]).toEqual(['0', '9']);
  });

  it('shares one ResizeObserver across 100 notes, skips getComputedStyle while collapsed, and avoids re-rendering on row hover or page turn', () => {
    const noteObservers = new Set<object>();
    const observedNotes = new Set<Element>();
    class CountingResizeObserver {
      observe(el: Element): void {
        if (!el.classList.contains('asi-reader-side__note-text')) return;
        noteObservers.add(this);
        observedNotes.add(el);
      }
      unobserve(el: Element): void { observedNotes.delete(el); }
      disconnect(): void { observedNotes.clear(); }
    }
    Reflect.set(window, 'ResizeObserver', CountingResizeObserver);
    const computedStyle = vi.spyOn(window, 'getComputedStyle');
    const draft = draftOf(bookPdf('f00d', 'Book.pdf', 120), [], { templateId: null, createMode: 'new', folder: 'Book' });
    const job = sessionStandIn({
      reader: memoryReader(draft.pdf),
      document: { info: { outline: [], pageCount: 120 }, pageSize: () => ({ width: 600, height: 800 }) },
      texts: new PageTexts(() => Promise.resolve([])),
    }, { state: { draft } }).session;
    for (let i = 0; i < 100; i++) {
      job.reader.edit({
        type: 'highlight',
        highlight: { id: `h-${i}`, page: i, rects: [[10, 10, 90, 20]], text: `Passage ${i}`, color: 'yellow', createdAt: i + 1, note: `Note ${i} body` },
      });
    }
    let sideCommits = 0;
    let turnPage!: (page: number) => void;
    function Harness(): React.JSX.Element {
      const [viewer, dispatch] = useReducer(viewerReducer, undefined, () => initialViewer(0));
      turnPage = (page: number) => dispatch({ type: 'goto', page, pageCount: 120 });
      const value = useMemo(() => ({ viewer, dispatch }), [viewer]);
      const inbox = useMemo(() => new PlaceInbox(), []);
      return React.createElement(PagesProvider, {
        value,
        children: React.createElement(
          React.Profiler,
          { id: 'reader', onRender: () => { sideCommits++; } },
          React.createElement(ReaderView, { inbox, compact: false, floating: false, statblocks: [] }),
        ),
      });
    }
    const host = document.body.appendChild(document.createElement('div'));
    root = createRoot(host);
    try {
      act(() => root?.render(React.createElement(PanelProvider, { value: panelOf(job), children: React.createElement(Harness) })));
      computedStyle.mockClear();
      act(() => [...host.querySelectorAll<HTMLElement>('.asi-reader-side [role="radio"]')].find((each) => each.textContent === t('reader.side.highlights'))?.click());
      // 100 collapsed notes share 1 ResizeObserver (not 100) and skip getComputedStyle on mount.
      const noteCalls = computedStyle.mock.calls.filter(([el]) => el instanceof Element && el.classList.contains('asi-reader-side__note-text')).length;
      expect([noteObservers.size, observedNotes.size, noteCalls]).toEqual([1, 100, 0]);

      // Hovering rows to prepare drag links triggers zero React commits.
      sideCommits = 0;
      const rows = host.querySelectorAll<HTMLElement>('.asi-reader-side__highlight button.asi-reader-side__row');
      for (let i = 0; i < 10; i++) {
        act(() => { rows[i]?.dispatchEvent(new MouseEvent('pointerover', { bubbles: true })); });
      }
      expect(sideCommits).toBe(0);

      // Turning pages does not re-read getComputedStyle on any of the 100 notes.
      computedStyle.mockClear();
      act(() => turnPage(15));
      act(() => turnPage(30));
      const turnNoteCalls = computedStyle.mock.calls.filter(([el]) => el instanceof Element && el.classList.contains('asi-reader-side__note-text')).length;
      expect(turnNoteCalls).toBe(0);
    } finally {
      Reflect.deleteProperty(window, 'ResizeObserver');
    }
  });
});
