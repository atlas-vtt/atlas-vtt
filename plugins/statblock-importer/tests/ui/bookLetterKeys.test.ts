// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { App, Scope } from 'obsidian';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BookSession } from '../../src/book/BookSession';
import { t } from '../../src/i18n';
import { PageTexts } from '../../src/read/pageTexts';
import { PlaceInbox } from '../../src/read/placeInbox';
import type { ReaderPage as ReaderPageData } from '../../src/read/readerTypes';
import { draftOf } from '../../src/scanJob/book/bookDraft';
import { ImporterSettings } from '../../src/plugin/importerSettings';
import { BookShell } from '../../src/ui/panel/BookShell';
import { PanelProvider, type Panel, type PanelView, type ViewPlace } from '../../src/ui/panel/PanelContext';
import { ViewChoices } from '../../src/ui/panel/viewChoices';
import { usePages } from '../../src/ui/read/PagesContext';
import { registerScanKeys, ScanKeys } from '../../src/ui/read/scanKeys';
import type { PageSlot } from '../../src/ui/read/SpreadView';
import { bookPdf } from '../scanJob/scanFixtures';
import { memoryReader } from '../read/readerFixtures';
import { panelOf } from '../support/panelStandIn';
import { sessionStandIn } from '../support/sessionStandIn';
import { Notice } from '../mocks/obsidian';

/**
 * The book's letters in its real shell, as Obsidian hands them to the book's scope: W closes this view as its close
 * button does, M stashes it as its stash button does, D opens the page in view in another view while the book may have one, B marks and unmarks the page in
 * view as the bookmark button does, and L copies the link the page's link button copies.
 */

vi.mock('../../src/ui/read/SpreadView', () => ({
  SpreadView: ({ renderPage }: { renderPage: (slot: PageSlot) => React.JSX.Element }): React.JSX.Element => {
    const { viewer } = usePages();
    return React.createElement('div', { className: 'asi-book-spread' }, renderPage({ page: viewer.page, width: 600, height: 800, scale: 1, base: 1, onEmptyPress: () => undefined }));
  },
}));

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

const PAGES = 12;
const EMPTY_PAGE: ReaderPageData = { toPage: [1, 0, 0, -1, 0, 800], lines: [], links: [] };
const roots: Root[] = [];
const sessions: BookSession[] = [];

afterEach(async () => {
  act(() => {
    for (const root of roots.splice(0)) root.unmount();
  });
  for (const job of sessions.splice(0)) await job.reader.close();
  vi.restoreAllMocks();
  Notice.shown.length = 0;
  document.body.replaceChildren();
});

function book(page: number): BookSession {
  const draft = draftOf(bookPdf('beef', 'Tome.pdf', PAGES), [], { templateId: null, createMode: 'new', folder: 'Tome' });
  const reader = memoryReader(draft.pdf, undefined, () => Promise.resolve(EMPTY_PAGE));
  reader.edit({ type: 'view', page });
  reader.edit({ type: 'layout', layout: 'single' });
  const { session } = sessionStandIn({
    extracts: false,
    reader,
    fileName: 'Tome.pdf',
    source: { kind: 'vault', path: 'Books/Tome.pdf' },
    document: { info: { outline: [], pageCount: PAGES }, pageSize: () => ({ width: 600, height: 800 }), cachedPageImage: () => null, pageImage: () => new Promise(() => undefined), pageLabels: () => Promise.resolve(null) },
    texts: new PageTexts(() => Promise.resolve([])),
  }, { state: { draft } });
  sessions.push(session);
  return session;
}

/** A vault that holds the book's PDF and writes a link as `[[path#subpath|alias]]`. */
const vaultApp = { vault: { getFileByPath: (path: string) => ({ path }) }, fileManager: { generateMarkdownLink: (file: { path: string }, _from: string, subpath: string, alias: string) => `[[${file.path}${subpath}|${alias}]]` } } as unknown as App;

interface Shell {
  readonly host: HTMLElement;
  /** The letter as the book's scope hears it from the pages: whether the book used it. */
  readonly press: (key: string, init?: KeyboardEventInit) => boolean;
}

async function shell(job: BookSession, parts: Partial<Panel>): Promise<Shell> {
  const settings = new ImporterSettings({ loadData: () => Promise.resolve({ pageTurnAnimation: false, pageTurnSound: false }), saveData: () => Promise.resolve() });
  await settings.load();
  const keys = new ScanKeys();
  const bound = new Map<string, (event: KeyboardEvent) => unknown>();
  registerScanKeys({ register: (modifiers: string[], key: string, func: (event: KeyboardEvent) => unknown) => bound.set(`${modifiers.join('+')}|${key}`, func), unregister: () => undefined } as unknown as Scope, keys);
  const host = document.body.appendChild(document.createElement('div'));
  host.className = 'asi-importer asi-panel__host';
  const root = createRoot(host);
  roots.push(root);
  act(() => root.render(React.createElement(PanelProvider, { value: panelOf(job, { app: vaultApp, settings, keys, ...parts }), children: React.createElement(BookShell, { inbox: new PlaceInbox() }) })));
  await act(() => new Promise<void>((done) => { window.setTimeout(done, 40); }));
  return {
    host,
    press: (key, init = {}) => {
      const event = new KeyboardEvent('keydown', { key, ...init });
      Object.defineProperty(event, 'target', { value: host.querySelector('.asi-book-spread') });
      let result: unknown;
      act(() => {
        result = bound.get(`|${key.toLowerCase()}`)?.(event);
      });
      return result === false;
    },
  };
}

const viewOf = (job: BookSession, opened: ViewPlace[], allow: () => boolean): PanelView => ({ number: 1, choices: new ViewChoices(job, true), openView: (place) => { opened.push(place); return true; }, canOpenView: allow });

describe('W, M and D: the view\'s own letters', () => {
  it('W closes this view as its close button does, and does nothing where the book has no panel of its own', async () => {
    const close = vi.fn();
    const inPanel = await shell(book(3), { close });
    expect([inPanel.press('w'), close.mock.calls.length]).toEqual([true, 1]);
    expect([inPanel.press('w', { ctrlKey: true }), inPanel.press('w', { shiftKey: true }), close.mock.calls.length]).toEqual([false, false, 1]);
    const onScreen = await shell(book(3), {});
    expect(onScreen.press('w')).toBe(false);
  });

  it('M stashes this view as its stash button does, and does nothing where the book has no panel of its own', async () => {
    const stash = vi.fn();
    const inPanel = await shell(book(3), { stash });
    expect([inPanel.press('m'), stash.mock.calls.length]).toEqual([true, 1]);
    expect([inPanel.press('m', { ctrlKey: true }), inPanel.press('m', { shiftKey: true }), stash.mock.calls.length]).toEqual([false, false, 1]);
    const onScreen = await shell(book(3), {});
    expect(onScreen.press('m')).toBe(false);
  });

  it('D opens the page in view in another view, and none at the views a book may have, keeping the key there', async () => {
    const job = book(5);
    const opened: ViewPlace[] = [];
    let allow = true;
    const { press } = await shell(job, { view: viewOf(job, opened, () => allow) });
    expect([press('d'), opened]).toEqual([true, [{ page: 5, top: null }]]);
    allow = false;
    expect([press('d'), opened.length]).toEqual([true, 1]);
    const onScreen = await shell(book(5), {});
    expect(onScreen.press('d')).toBe(false);
  });
});

describe('B and L: the page\'s own letters', () => {
  it('B marks the page in view and takes the mark off again, as the bookmark button does, its tooltip naming the key', async () => {
    const job = book(4);
    const { host, press } = await shell(job, {});
    expect(host.querySelector(`[aria-label="${t('book.bookmarks.markKey', { key: 'B' })}"]`)).not.toBeNull();
    expect([press('b'), job.reader.store.getState().bookmarks]).toEqual([true, [4]]);
    expect(host.querySelector(`[aria-label="${t('book.bookmarks.unmarkKey', { key: 'B' })}"]`)?.getAttribute('aria-pressed')).toBe('true');
    // A page newly marked opens its name to be typed, as a press of the button does; Escape lets go of it.
    const field = host.querySelector<HTMLInputElement>('.asi-book-marks__input');
    act(() => void field?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    expect([press('b'), job.reader.store.getState().bookmarks]).toEqual([true, []]);
  });

  it('L copies the link the page\'s link button copies, and says so', async () => {
    const copied: string[] = [];
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: (text: string) => { copied.push(text); return Promise.resolve(); } } });
    const { host, press } = await shell(book(6), {});
    expect(press('l')).toBe(true);
    const button = host.querySelector<HTMLButtonElement>(`[aria-label="${t('reader.copyPageLinkKey', { key: 'L' })}"]`);
    act(() => button?.click());
    await act(() => Promise.resolve());
    expect(copied).toEqual([`[[Books/Tome.pdf#page=7|${t('reader.link.alias', { book: 'Tome', page: 7 })}]]`, copied[0]]);
    expect(Notice.shown).toEqual([t('reader.link.copied'), t('reader.link.copied')]);
  });
});
