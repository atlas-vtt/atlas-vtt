// @vitest-environment jsdom
import React, { act, useMemo, useReducer } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../src/i18n';
import { PlaceInbox } from '../../src/read/placeInbox';
import { draftOf } from '../../src/scanJob/book/bookDraft';
import { PageTexts } from '../../src/read/pageTexts';
import type { OutlineEntry } from '../../src/source/pdfTypes';
import type { BookSession } from '../../src/book/BookSession';
import type { ImporterSettings } from '../../src/plugin/importerSettings';
import { freshView, type KeptView } from '../../src/ui/panel/keptView';
import { PanelProvider } from '../../src/ui/panel/PanelContext';
import { ReaderView } from '../../src/ui/read/ReaderView';
import { PagesProvider } from '../../src/ui/read/PagesContext';
import { initialViewer, viewerReducer } from '../../src/ui/scan/book/viewerState';
import { bookPdf } from '../scanJob/scanFixtures';
import { memoryReader } from './readerFixtures';
import { panelOf } from '../support/panelStandIn';
import { sessionStandIn } from '../support/sessionStandIn';

// The spread needs a laid out page; what counts here is whether the side panel lies over it.
vi.mock('../../src/ui/read/SpreadView', () => ({
  SpreadView: (): React.JSX.Element => React.createElement('div', { className: 'spread' }),
}));

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

const PAGES = 40;
const OUTLINE: readonly OutlineEntry[] = [{ title: 'Caves', page: 20, top: null, children: [] }];
const LARGE_OUTLINE: readonly OutlineEntry[] = Array.from({ length: 100 }, (_, chapter) => ({
  title: `Chapter ${chapter + 1}`,
  page: chapter % PAGES,
  top: null,
  children: Array.from({ length: 3 }, (_, section) => ({
    title: `Section ${chapter + 1}.${section + 1}`,
    page: (chapter + section) % PAGES,
    top: null,
    children: [],
  })),
}));

let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.replaceChildren();
});

function Read({ scanJob, compact }: { scanJob: BookSession; compact: boolean }): React.JSX.Element {
  const [viewer, dispatch] = useReducer(viewerReducer, undefined, () => initialViewer(0));
  const value = useMemo(() => ({ viewer, dispatch }), [viewer]);
  const inbox = useMemo(() => new PlaceInbox(), []);
  const view = React.createElement('output', { key: 'page', 'data-page': viewer.page });
  return React.createElement(PagesProvider, { value, children: [React.createElement(ReaderView, { key: 'read', inbox, compact, floating: false, statblocks: [] }), view] });
}

/** The Read tab of a forty-page book with an outline, in a panel as wide as `compact` says; `resize` makes it wider or narrower. */
function mounted(compact: boolean, outline: readonly OutlineEntry[] = OUTLINE, kept?: KeptView): { readonly host: HTMLElement; readonly resize: (compact: boolean) => void } {
  const draft = draftOf(bookPdf('f00d', 'Book.pdf', PAGES), [], { templateId: null, createMode: 'new', folder: 'Book' });
  const scanJob = sessionStandIn({
    reader: memoryReader(draft.pdf),
    document: { info: { outline, pageCount: PAGES }, pageSize: () => ({ width: 600, height: 800 }) },
    texts: new PageTexts(() => Promise.resolve([])),
  }, { state: { draft } }).session;
  const panel = panelOf(scanJob, { settings: { setPageLayout: () => undefined } as unknown as ImporterSettings, ...(kept && { kept }) });
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  const render = (narrow: boolean): void => act(() => root?.render(React.createElement(PanelProvider, { value: panel, children: React.createElement(Read, { scanJob, compact: narrow }) })));
  render(compact);
  return { host, resize: render };
}

function side(host: HTMLElement): Element | null {
  return host.querySelector('.asi-reader-side');
}

function toggle(host: HTMLElement): void {
  act(() => host.querySelector<HTMLElement>(`[aria-label="${t('reader.side.show')}"]`)?.click());
}

describe('the Read tab\'s side panel in a compact panel', () => {
  it('stands beside the pages in a wide panel and stays open after a pick', () => {
    const { host } = mounted(false);
    expect(host.querySelector('.asi-reader')?.hasAttribute('data-compact')).toBe(false);
    act(() => host.querySelector<HTMLElement>('.asi-reader-side__row')?.click());
    expect([host.querySelector('output')?.dataset.page, side(host) !== null]).toEqual(['20', true]);
  });

  it('starts closed, and closes once it took the reader to a place or a press lands on the pages', () => {
    const { host } = mounted(true);
    expect([host.querySelector('.asi-reader')?.hasAttribute('data-compact'), side(host)]).toEqual([true, null]);
    toggle(host);
    act(() => host.querySelector<HTMLElement>('.asi-reader-side__row')?.click());
    expect([host.querySelector('output')?.dataset.page, side(host)]).toEqual(['20', null]);
    toggle(host);
    act(() => host.querySelector('.asi-reader__scrim')?.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, cancelable: true })));
    expect(side(host)).toBeNull();
  });

  it('shows its bookmarks, whatever list it showed, with the name to type when a page is bookmarked, and opened again later asks for no name', () => {
    const { host } = mounted(false);
    expect(host.querySelector('.asi-reader-side__tree')).not.toBeNull();
    act(() => host.querySelector<HTMLElement>('.asi-book-marks__toggle')?.click());
    const input = host.querySelector<HTMLInputElement>('.asi-reader-side .asi-book-marks__input');
    expect([host.querySelector('.asi-reader-side__tree'), input !== null, host.ownerDocument.activeElement === input]).toEqual([null, true, true]);
    act(() => host.querySelector<HTMLElement>(`[aria-label="${t('reader.side.hide')}"]`)?.click());
    expect(side(host)).toBeNull();
    toggle(host);
    expect([host.querySelector('.asi-reader-side__tree') !== null, host.querySelector('.asi-book-marks__input')]).toEqual([true, null]);
  });

  it('opens, where it was closed, on the bookmarks for the name of a page newly bookmarked', () => {
    const { host } = mounted(true);
    expect(side(host)).toBeNull();
    act(() => host.querySelector<HTMLElement>('.asi-book-marks__toggle')?.click());
    expect(host.querySelector('.asi-reader-side .asi-book-marks__input')).not.toBeNull();
  });

  it('closes as the panel becomes compact', () => {
    const { host, resize } = mounted(false);
    expect(side(host)).not.toBeNull();
    resize(true);
    expect(side(host)).toBeNull();
  });

  it('virtualizes a large nested outline so only entries near the viewport mount while clicks still navigate', () => {
    const { host } = mounted(false, LARGE_OUTLINE);
    const rows = host.querySelectorAll<HTMLElement>('.asi-reader-side__row');
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.length).toBeLessThan(40);
    act(() => rows[1]?.click());
    expect(host.querySelector('output')?.dataset.page).toBe('0');
    act(() => rows[2]?.click());
    expect(host.querySelector('output')?.dataset.page).toBe('1');
  });

  it('indents a nested entry inside its row, so every row spans the list, and scrolls in an area Atlas gives its own scrollbar', () => {
    const { host } = mounted(false, LARGE_OUTLINE);
    const items = [...host.querySelectorAll<HTMLElement>('.asi-reader-side__tree-item')];
    const nested = items.filter((item) => item.style.getPropertyValue('--asi-outline-indent') !== '');
    expect(nested.length).toBeGreaterThan(0);
    // The item itself keeps the list's whole width: no padding or margin of its own narrows its row.
    expect(items.map((item) => [item.style.paddingInlineStart, item.style.paddingLeft, item.style.marginLeft].join('')).join('')).toBe('');
    // Atlas takes an element for one of its scroll areas by a class that begins with `atlas-`.
    const area = host.querySelector('.asi-reader-side__body');
    expect(area?.tagName).toBe('DIV');
    expect(/(^| )atlas-/.test(area?.getAttribute('class') ?? '')).toBe(true);
  });
});

/** Two chapters with a section each, then the same places again as a list "by danger", which leads nowhere itself. */
const WITH_LIST: readonly OutlineEntry[] = [
  { title: 'The Wilds', page: 3, top: null, children: [{ title: 'Fen', page: 4, top: null, children: [] }] },
  { title: 'The Caves', page: 20, top: null, children: [{ title: 'Deeps', page: 24, top: null, children: [] }] },
  { title: 'Lairs by danger', page: null, top: null, children: [{ title: 'Deeps', page: 24, top: null, children: [] }, { title: 'Fen', page: 4, top: null, children: [] }] },
];

describe('what the contents list shows', () => {
  const rows = (host: HTMLElement): string[] => [...host.querySelectorAll('.asi-reader-side__text')].map((each) => each.textContent ?? '');
  const filter = (host: HTMLElement): HTMLButtonElement | null => host.querySelector<HTMLButtonElement>('.asi-reader-side__filter');
  /** The custom Atlas-styled menu the switch opens: its items, and a press on the one named. */
  function menu(host: HTMLElement): { readonly items: [string, boolean | null][]; readonly choose: (title: string) => void } {
    const trigger = filter(host);
    act(() => {
      trigger?.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0 }));
      trigger?.click();
    });
    const rows = [...document.querySelectorAll<HTMLElement>('[role="menu"] [role="menuitemcheckbox"]')];
    return {
      items: rows.map((row) => [row.querySelector('.asi-ctx-item__label')?.textContent ?? row.textContent ?? '', row.getAttribute('aria-checked') === 'true']),
      choose: (title) => act(() => {
        const target = rows.find((row) => (row.querySelector('.asi-ctx-item__label')?.textContent ?? row.textContent) === title);
        target?.click();
      }),
    };
  }

  it('is the book\'s own entries, without a list that names its pages again; the list is one of the choices at the search\'s end, by its own name', () => {
    const { host } = mounted(false, WITH_LIST);
    // Before the first chapter every chapter stands closed.
    expect(rows(host)).toEqual(['The Wilds', 'The Caves']);
    for (const title of ['The Caves', 'The Wilds']) act(() => host.querySelector<HTMLElement>(`[aria-label="${t('reader.contents.open', { title })}"]`)?.click());
    expect(rows(host)).toEqual(['The Wilds', 'Fen', 'The Caves', 'Deeps']);
    const shown = menu(host);
    expect(shown.items).toEqual([[t('reader.contents.all'), true], [t('reader.contents.chapters'), false], ['Lairs by danger', false], [t('reader.contents.pages'), false]]);
    shown.choose('Lairs by danger');
    expect([rows(host), filter(host)?.hasAttribute('data-on')]).toEqual([['Deeps', 'Fen'], true]);
    menu(host).choose(t('reader.contents.chapters'));
    expect(rows(host)).toEqual(['The Wilds', 'The Caves']);
    menu(host).choose(t('reader.contents.pages'));
    expect([host.querySelector('.asi-reader-side__thumbs') !== null, filter(host)?.hasAttribute('data-on'), host.querySelector('.asi-reader-side__search-field')?.getAttribute('aria-label')]).toEqual([true, true, t('reader.side.search.pages')]);
    menu(host).choose(t('reader.contents.all'));
    expect([rows(host), filter(host)?.hasAttribute('data-on'), host.querySelector('.asi-reader-side__search-field')?.getAttribute('aria-label')]).toEqual([['The Wilds', 'Fen', 'The Caves', 'Deeps'], false, t('reader.side.search.contents')]);
  });

  it('shows three tabs (Contents, Bookmarks, Highlights), switches Contents to page thumbnails even on a flat outline, and remembers the view across reopening', () => {
    const kept = freshView();
    const { host } = mounted(false, OUTLINE, kept);
    expect([...host.querySelectorAll('.asi-reader-side__tabs button')].map((button) => button.textContent)).toEqual([
      t('reader.side.contents'),
      t('reader.side.bookmarks'),
      t('reader.side.highlights'),
    ]);
    expect(filter(host)).not.toBeNull();
    const shown = menu(host);
    expect(shown.items).toEqual([[t('reader.contents.all'), true], [t('reader.contents.pages'), false]]);
    shown.choose(t('reader.contents.pages'));
    expect([host.querySelector('.asi-reader-side__thumbs') !== null, filter(host)?.hasAttribute('data-on'), kept.contentsView]).toEqual([true, true, { kind: 'pages' }]);
    expect(host.querySelector('[role="separator"][aria-orientation="vertical"]')).not.toBeNull();
    act(() => host.querySelector<HTMLElement>(`[aria-label="${t('reader.side.hide')}"]`)?.click());
    toggle(host);
    expect([host.querySelector('.asi-reader-side__thumbs') !== null, filter(host)?.hasAttribute('data-on')]).toEqual([true, true]);
  });
});
