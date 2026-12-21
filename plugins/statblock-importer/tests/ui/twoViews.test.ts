// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Menu } from 'obsidian';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BookSession } from '../../src/book/BookSession';
import { t } from '../../src/i18n';
import { PageTexts } from '../../src/read/pageTexts';
import { PlaceInbox } from '../../src/read/placeInbox';
import type { Highlight, ReaderPage as ReaderPageData } from '../../src/read/readerTypes';
import { draftOf } from '../../src/scanJob/book/bookDraft';
import { ImporterSettings } from '../../src/plugin/importerSettings';
import { BookShell } from '../../src/ui/panel/BookShell';
import { PanelProvider, type PanelView, type ViewPlace } from '../../src/ui/panel/PanelContext';
import { ViewChoices } from '../../src/ui/panel/viewChoices';
import { usePages } from '../../src/ui/read/PagesContext';
import type { PageSlot } from '../../src/ui/read/SpreadView';
import { bookPdf } from '../scanJob/scanFixtures';
import { memoryReader } from '../read/readerFixtures';
import { panelOf } from '../support/panelStandIn';
import { sessionStandIn } from '../support/sessionStandIn';

/**
 * Several views of one book in the reader and shell: Ctrl/Cmd+press and middle-press on every jump target open a new
 * view while the current view stays, middle-press on other buttons does nothing, the page context menu opens a new view
 * until the limit, each view keeps its own way back and choices, promotion writes the view's choices and page to the
 * book, and a tool on in one view disables tools in the other with its reason.
 */

vi.mock('../../src/ui/read/SpreadView', () => ({
  SpreadView: ({ renderPage }: { renderPage: (slot: PageSlot) => React.JSX.Element }): React.JSX.Element => {
    const { viewer } = usePages();
    return React.createElement('div', { className: 'asi-book-spread' }, renderPage({ page: viewer.page, width: 600, height: 800, scale: 1, base: 1, onEmptyPress: () => undefined }));
  },
}));
vi.mock('../../src/ui/tokens/TokenTool', () => ({ TokenTool: (): React.JSX.Element => React.createElement('div', { className: 'tokens-tool' }) }));

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

interface ShownItem { readonly title: string; readonly disabled?: boolean; readonly handler?: (event: MouseEvent) => void }

const PAGES = 30;
const HIGHLIGHT: Highlight = { id: 'h1', page: 18, rects: [[72, 120, 300, 134]], text: 'Lair of the wyrm', color: 'yellow', createdAt: 1 };

const REF_TEXT = 'See page 12 for the vault.';
const PAGE_ZERO: ReaderPageData = {
  toPage: [1, 0, 0, -1, 0, 800],
  lines: [{
    first: 0,
    text: REF_TEXT,
    boxes: [...REF_TEXT].flatMap((_, i) => [40 + i * 7, 100, 47 + i * 7, 112]),
    box: [40, 100, 40 + REF_TEXT.length * 7, 112],
    dir: [1, 0],
  }],
  links: [{ rect: [40, 200, 180, 216], target: { kind: 'page', page: 9, top: 80 } }],
};

const EMPTY_PAGE: ReaderPageData = { toPage: [1, 0, 0, -1, 0, 800], lines: [], links: [] };

const roots: Root[] = [];
const sessions: BookSession[] = [];

afterEach(async () => {
  act(() => {
    for (const root of roots.splice(0)) root.unmount();
  });
  for (const job of sessions.splice(0)) await job.reader.close();
  Reflect.set(Menu, 'shown', null);
  document.body.replaceChildren();
});

async function makeSettings(): Promise<ImporterSettings> {
  const settings = new ImporterSettings({ loadData: () => Promise.resolve({ pageTurnAnimation: false, pageTurnSound: false }), saveData: () => Promise.resolve() });
  await settings.load();
  return settings;
}

function makeBook(): BookSession {
  const draft = draftOf(bookPdf('beef', 'Tome.pdf', PAGES), [], { templateId: null, createMode: 'new', folder: 'Tome' });
  const reader = memoryReader(draft.pdf, undefined, (page) => Promise.resolve(page === 0 ? PAGE_ZERO : EMPTY_PAGE));
  reader.edit({ type: 'view', page: 0 });
  reader.edit({ type: 'layout', layout: 'single' });
  reader.edit({ type: 'toggleBookmark', page: 14 });
  reader.edit({ type: 'highlight', highlight: HIGHLIGHT });
  const outline = [{ title: 'Chapter Two', page: 7, top: 44, children: [] }, { title: 'Appendix', page: 22, top: null, children: [] }];
  const texts = new PageTexts(() => Promise.resolve([]));
  const { session } = sessionStandIn({
    extracts: false,
    reader,
    document: {
      info: { outline, pageCount: PAGES },
      pageSize: () => ({ width: 600, height: 800 }),
      cachedPageImage: () => null,
      pageImage: () => new Promise(() => undefined),
      pageLabels: () => Promise.resolve(['i', 'ii', ...Array.from({ length: PAGES - 2 }, (_, index) => String(index + 1))]),
    },
    texts,
  }, { state: { draft } });
  sessions.push(session);
  return session;
}

function mountShell(job: BookSession, settings: ImporterSettings, view: PanelView, startPage?: number): HTMLElement {
  const host = document.createElement('div');
  host.className = 'asi-importer asi-panel__host';
  host.setAttribute('data-atlas-panel', 'floating');
  document.body.append(host);
  const root = createRoot(host);
  roots.push(root);
  const kept = startPage === undefined ? undefined : { zoom: null, side: true, list: null, contentsView: null, tool: null, page: startPage };
  act(() => root.render(React.createElement(PanelProvider, { value: panelOf(job, { settings, view, ...(kept && { kept }) }), children: React.createElement(BookShell, { inbox: new PlaceInbox() }) })));
  return host;
}

const settle = (ms = 40): Promise<void> => act(() => new Promise<void>((done) => { window.setTimeout(done, ms); }));
const shownPage = (host: HTMLElement): string | null => host.querySelector('.asi-reader-page')?.getAttribute('data-reader-page') ?? null;
const sideTab = (host: HTMLElement, label: string): void => act(() => [...host.querySelectorAll<HTMLElement>('.asi-reader-side [role="radio"]')].find((each) => each.textContent === label)?.click());
const ctrlClick = (element: Element | null): void => act(() => void element?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true })));
const middleClick = (element: Element | null): void => act(() => {
  element?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 1 }));
  element?.dispatchEvent(new MouseEvent('auxclick', { bubbles: true, cancelable: true, button: 1 }));
});

describe('two views of one book in the reader', () => {
  it('opens a new view on Ctrl+click and middle-click of every jump target while keeping the current view, and ignores middle-click on non-jump buttons', async () => {
    const job = makeBook();
    const settings = await makeSettings();
    const opened: ViewPlace[] = [];
    const view: PanelView = { number: 1, choices: new ViewChoices(job, true), openView: (place) => { opened.push(place); return true; }, canOpenView: () => true };
    const host = mountShell(job, settings, view);
    await settle(80);

    // 1. PDF link & 2. Page reference
    const pdfLink = host.querySelector('.asi-reader-link:not(.asi-reader-reference)');
    const pageRef = host.querySelector('.asi-reader-reference');
    ctrlClick(pdfLink);
    middleClick(pdfLink);
    ctrlClick(pageRef);
    middleClick(pageRef);

    // 3. Contents entry
    const contentsRow = host.querySelector('.asi-reader-side__tree button.asi-reader-side__row');
    ctrlClick(contentsRow);
    middleClick(contentsRow);

    // 4. Bookmark & middle-click on its Remove button (non-jump)
    sideTab(host, t('reader.side.bookmarks'));
    const bookmark = host.querySelector('button.asi-book-marks__go');
    const removeBookmark = host.querySelector('.asi-book-marks__remove');
    ctrlClick(bookmark);
    middleClick(bookmark);
    middleClick(removeBookmark);

    // 5. Highlight in side list
    sideTab(host, t('reader.side.highlights'));
    const highlightRow = host.querySelector('.asi-reader-side__highlight button.asi-reader-side__row');
    ctrlClick(highlightRow);
    middleClick(highlightRow);

    // 6. Search result
    act(() => host.querySelector<HTMLButtonElement>('.asi-book-find button')?.click());
    const input = host.querySelector<HTMLInputElement>('.asi-book-find input');
    act(() => {
      if (!input) return;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, 'Chapter');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await settle(80);
    const hit = host.querySelector('.asi-book-find__hit');
    ctrlClick(hit);
    // Re-open the results list to middle-click the hit as well.
    act(() => input?.click());
    await settle(40);
    middleClick(host.querySelector('.asi-book-find__hit'));

    expect(opened).toEqual([
      { page: 9, top: 80 }, { page: 9, top: 80 },
      { page: 13, top: null }, { page: 13, top: null },
      { page: 7, top: 44 }, { page: 7, top: 44 },
      { page: 14, top: null }, { page: 14, top: null },
      { page: 18, top: 120 }, { page: 18, top: 120 },
      { page: 7, top: 44 }, { page: 7, top: 44 },
    ]);
    // Current view stayed on page 0 and middle-clicking Remove did not delete the bookmark.
    expect([shownPage(host), job.reader.store.getState().bookmarks]).toEqual(['0', [14]]);
  });

  it('offers "Open in another view" in the page context menu, disabled at the view limit', async () => {
    const job = makeBook();
    const settings = await makeSettings();
    const opened: ViewPlace[] = [];
    let allow = true;
    const view: PanelView = { number: 1, choices: new ViewChoices(job, true), openView: (place) => { opened.push(place); return true; }, canOpenView: () => allow };
    const host = mountShell(job, settings, view);
    await settle(40);

    const openMenu = (): ShownItem[] => {
      Reflect.set(Menu, 'shown', null);
      act(() => void host.querySelector('.asi-reader-page')?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 100, clientY: 200 })));
      return (Reflect.get(Menu, 'shown') as { items: ShownItem[] } | null)?.items ?? [];
    };
    const item = openMenu().find((each) => each.title === t('reader.openView'));
    item?.handler?.(new MouseEvent('click'));
    allow = false;
    const atLimit = openMenu().find((each) => each.title === t('reader.openView'));
    expect([item?.disabled ?? false, opened.length, opened[0]?.page, atLimit?.disabled]).toEqual([false, 1, 0, true]);
  });

  it('keeps way back, layout, Zen, and tool exclusion independent per view, and writes promoted view state to the book', async () => {
    const job = makeBook();
    const settings = await makeSettings();
    const choices1 = new ViewChoices(job, true);
    const choices2 = new ViewChoices(job, false);
    const view1: PanelView = { number: 1, choices: choices1, openView: () => true, canOpenView: () => true };
    const view2: PanelView = { number: 2, choices: choices2, openView: () => true, canOpenView: () => true };
    const host1 = mountShell(job, settings, view1);
    const host2 = mountShell(job, settings, view2, 5);
    await settle(40);

    // Independent way back: jump in view 2 shows Back in view 2 only.
    act(() => host2.querySelector<HTMLButtonElement>('.asi-reader-side__tree button.asi-reader-side__row')?.click());
    await settle(40);
    const back1 = host1.querySelector('.asi-reader-bar__back');
    const back2 = host2.querySelector('.asi-reader-bar__back')?.getAttribute('aria-label');

    // Tool exclusion: turning on Tokens in view 1 disables tools in view 2 with its reason.
    const tokens1 = host1.querySelector<HTMLButtonElement>(`.asi-reader-tools [aria-label="${t('reader.tool.tokens')}"]`);
    act(() => tokens1?.click());
    const otherTool = host2.querySelector<HTMLButtonElement>(`.asi-reader-tools [aria-label="${t('reader.tool.otherView')}"]`);
    act(() => otherTool?.click());
    const blocked = [otherTool?.getAttribute('aria-disabled'), host2.querySelector('.tokens-tool')];
    act(() => tokens1?.click());
    const restored = host2.querySelector<HTMLButtonElement>(`.asi-reader-tools [aria-label="${t('reader.tool.tokens')}"]`)?.getAttribute('aria-disabled');

    // View 2 changes layout and Zen without touching the book's record; promotion writes view 2's page, layout, and Zen.
    act(() => choices2.setLayout('spread'));
    act(() => choices2.setZen(true));
    const beforePromote = { page: job.reader.store.getState().page, layout: job.reader.store.getState().layout, zen: job.reader.store.getState().zen };
    act(() => choices2.promote());
    await settle(40);
    const afterPromote = { page: job.reader.store.getState().page, layout: job.reader.store.getState().layout, zen: job.reader.store.getState().zen };

    expect([back1, back2, blocked, restored, beforePromote, afterPromote]).toEqual([
      null,
      t('reader.back', { page: 4 }),
      ['true', null],
      null,
      { page: 0, layout: 'single', zen: undefined },
      { page: 7, layout: 'spread', zen: true },
    ]);
  });
});
