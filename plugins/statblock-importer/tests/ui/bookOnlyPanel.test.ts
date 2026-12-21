// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MotionGlobalConfig } from 'framer-motion';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { BookSession } from '../../src/book/BookSession';
import type { Rect } from '../../src/panels/panelGeometry';
import type { PanelHandle } from '../../src/panels/LayerPanel';
import type { PanelLayers } from '../../src/panels/PanelLayers';
import { readPanelPrefs } from '../../src/panels/panelPrefs';
import { t } from '../../src/i18n';
import { ImporterSettings } from '../../src/plugin/importerSettings';
import { PageTexts } from '../../src/read/pageTexts';
import { PlaceInbox } from '../../src/read/placeInbox';
import { newReaderRecord } from '../../src/read/readerRecord';
import { draftOf } from '../../src/scanJob/book/bookDraft';
import { BookShell } from '../../src/ui/panel/BookShell';
import { SPINE } from '../../src/ui/read/spreadShape';
import { PanelProvider } from '../../src/ui/panel/PanelContext';
import { atlasView, layersOver, page, workspaceOf } from '../panels/panelHarness';
import { pointer } from '../panels/render';
import { memoryReader } from '../read/readerFixtures';
import { bookPdf } from '../scanJob/scanFixtures';
import '../support/panelDom';
import { panelOf } from '../support/panelStandIn';
import { sessionStandIn } from '../support/sessionStandIn';

// jsdom lays nothing out: the pages and the tools' views stand in; the panel layer, its frame and the shell are real.
vi.mock('../../src/ui/read/SpreadView', () => ({ SpreadView: (): React.JSX.Element => React.createElement('div', { className: 'spread' }) }));
vi.mock('../../src/ui/scan/ExtractView', () => ({ ExtractView: (): React.JSX.Element => React.createElement('div', { className: 'extract' }) }));
vi.mock('../../src/ui/tokens/TokenTool', () => ({ TokenTool: (): React.JSX.Element => React.createElement('div', { className: 'tokens' }) }));

beforeAll(() => { MotionGlobalConfig.skipAnimations = true; });
afterAll(() => { MotionGlobalConfig.skipAnimations = false; });
afterEach(() => document.body.replaceChildren());

/** The layer over Atlas's view is 1600 by 1000 px (`laidOut`); a first panel opens at 320, 100, 960 by 800 (`firstRect`). */
const FIRST: Rect = { x: 320, y: 100, width: 960, height: 800 };
const PORTRAIT = { width: 600, height: 800 };
const LANDSCAPE = { width: 800, height: 600 };

async function settingsWith(data: unknown = {}): Promise<ImporterSettings> {
  const settings = new ImporterSettings({ loadData: () => Promise.resolve(data), saveData: () => Promise.resolve() });
  await settings.load();
  return settings;
}

/** How a book's panel was left showing it, as its reader record keeps it: Zen mode, one page or two. */
interface Choices {
  readonly bookOnly?: boolean;
  readonly pageLayout?: 'single' | 'spread';
}

function bookSession(pageSize: { width: number; height: number }, extracts: boolean, choices: Choices = {}): BookSession {
  const draft = draftOf(bookPdf('f00d', 'Book.pdf', 12), [], { templateId: null, createMode: 'new', folder: 'Book' });
  const record = { ...newReaderRecord(draft.pdf), ...(choices.bookOnly ? { zen: true } : {}), ...(choices.pageLayout ? { layout: choices.pageLayout } : {}) };
  return sessionStandIn({
    extracts,
    reader: memoryReader(draft.pdf, record),
    document: { info: { outline: [], pageCount: 12 }, pageSize: () => pageSize },
    texts: new PageTexts(() => Promise.resolve([])),
  }, { state: { draft } }).session;
}

interface OpenBook {
  readonly session: BookSession;
  readonly handle: () => PanelHandle;
  readonly frame: () => HTMLElement;
  /** The panel's floating box as its frame stands in the layer. */
  readonly box: () => Rect;
}

/** A book's shell in a panel of the real layer, as the importer mounts it; its panel reaches the layer through its handle. */
async function openBook(layers: PanelLayers, settings: ImporterSettings, { key = 'book:1', pageSize = PORTRAIT, extracts = true, choices = {} as Choices } = {}): Promise<OpenBook> {
  const session = bookSession(pageSize, extracts, choices);
  const shown = page({
    key,
    mount: (host, handle) => {
      const root = createRoot(host);
      const value = panelOf(session, { settings, showFull: () => handle.setMode('full'), setShape: (shape) => handle.setShape(shape) });
      root.render(React.createElement(PanelProvider, { value, children: React.createElement(BookShell, { inbox: new PlaceInbox() }) }));
      return () => root.unmount();
    },
  });
  await act(() => layers.open(shown.panel));
  const frame = (): HTMLElement => shown.host()!.closest<HTMLElement>('.asi-panel')!;
  return {
    session,
    handle: () => shown.handle()!,
    frame,
    box: () => {
      const { left, top, width, height } = frame().style;
      return { x: parseFloat(left), y: parseFloat(top), width: parseFloat(width), height: parseFloat(height) };
    },
  };
}

/** The layer over Atlas's view, and the choices each book opened in the test was left with (`choices`). */
async function view(choices: Choices = {}) {
  const { app } = workspaceOf('floating');
  const { stand } = await atlasView();
  return { app, layers: layersOver(app, stand), settings: await settingsWith({}), choices };
}

/** Zen mode turned on or off in `book`, as its button does. */
const zen = (book: OpenBook, on: boolean): void => act(() => book.session.reader.edit({ type: 'zen', zen: on }));
const layoutIn = (book: OpenBook, layout: 'single' | 'spread'): void => act(() => book.session.reader.edit({ type: 'layout', layout }));

const shaped = (book: OpenBook): boolean => book.frame().hasAttribute('data-shaped');
const toolButton = (book: OpenBook, label: string): HTMLButtonElement | null => book.frame().querySelector<HTMLButtonElement>(`.asi-reader-tools [aria-label="${label}"]`);

describe('book only, in the panel layer', () => {
  it('fits the panel to two pages and the spine at its height around its middle, and gives its box back as it ends', async () => {
    const { layers, settings, choices } = await view();
    const book = await openBook(layers, settings, { choices });
    expect([book.box(), shaped(book)]).toEqual([FIRST, false]);
    zen(book, true);
    expect([book.box(), shaped(book)]).toEqual([{ x: 200 - SPINE / 2, y: 100, width: 2 * 600 + SPINE, height: 800 }, true]);
    zen(book, false);
    expect([book.box(), shaped(book)]).toEqual([FIRST, false]);
  });

  it('fits one page as the layout changes to it, at the same height around the same middle, and leaves for the first box', async () => {
    const { layers, settings, choices } = await view({ bookOnly: true });
    const book = await openBook(layers, settings, { choices });
    layoutIn(book, 'single');
    expect(book.box()).toEqual({ x: 500, y: 100, width: 600, height: 800 });
    layoutIn(book, 'spread');
    expect(book.box()).toEqual({ x: 200 - SPINE / 2, y: 100, width: 2 * 600 + SPINE, height: 800 });
    zen(book, false);
    expect(book.box()).toEqual(FIRST);
  });

  it('comes back to its box after full screen and the stash, and leaves the full panel unshaped', async () => {
    const { layers, settings, choices } = await view({ bookOnly: true });
    const book = await openBook(layers, settings, { choices });
    const before = book.box();
    act(() => book.handle().setMode('full'));
    expect([book.frame().dataset.mode, shaped(book)]).toEqual(['full', false]);
    act(() => book.handle().setMode('floating'));
    expect([book.box(), shaped(book)]).toEqual([before, true]);
    act(() => book.handle().stash());
    act(() => book.handle().show());
    expect([book.box(), shaped(book)]).toEqual([before, true]);
  });

  it('leaves the shape while the token tool is on, for the box it had, and takes it again as the tool goes', async () => {
    const { layers, settings, choices } = await view({ bookOnly: true });
    const book = await openBook(layers, settings, { extracts: false, choices });
    const before = book.box();
    act(() => toolButton(book, t('reader.tool.tokens'))?.click());
    expect([book.frame().dataset.mode, book.frame().querySelector('.tokens') !== null, book.box(), shaped(book)]).toEqual(['floating', true, FIRST, false]);
    act(() => toolButton(book, t('reader.tool.tokens'))?.click());
    expect([book.box(), shaped(book), book.frame().querySelector('.tokens')]).toEqual([before, true, null]);
  });

  it('leaves the shape for statblock extraction, which shows over the whole view, and comes back to it as extraction goes', async () => {
    const { layers, settings, choices } = await view({ bookOnly: true });
    const book = await openBook(layers, settings, { choices });
    const before = book.box();
    act(() => toolButton(book, t('reader.tool.statblocks'))?.click());
    expect([book.frame().dataset.mode, book.frame().querySelector('.extract') !== null]).toEqual(['full', true]);
    act(() => book.handle().setMode('floating'));
    expect([book.box(), shaped(book)]).toEqual([FIRST, false]);
    act(() => toolButton(book, t('reader.tool.statblocks'))?.click());
    expect([book.box(), shaped(book)]).toEqual([before, true]);
  });

  it('gives a box of the size it had before from where the panel\'s top left was moved to, as it ends', async () => {
    const { layers, settings, choices } = await view({ bookOnly: true, pageLayout: 'single' });
    const book = await openBook(layers, settings, { choices });
    const header = book.frame().querySelector<HTMLElement>('[data-atlas-panel-drag]')!;
    pointer(header, 'pointerdown', { button: 0, pointerId: 1, clientX: 0, clientY: 0 });
    pointer(document, 'pointermove', { pointerId: 1, clientX: -300, clientY: 50 });
    pointer(document, 'pointerup', { pointerId: 1, clientX: -300, clientY: 50 });
    const moved = book.box();
    expect(moved).toEqual({ x: 200, y: 150, width: 600, height: 800 });
    zen(book, false);
    expect(book.box()).toEqual({ x: 200, y: 150, width: FIRST.width, height: FIRST.height });
  });

  it('opens a second book in its own pages\' shape', async () => {
    const { layers, settings, choices } = await view({ bookOnly: true, pageLayout: 'single' });
    const first = await openBook(layers, settings, { choices });
    const second = await openBook(layers, settings, { key: 'book:2', pageSize: LANDSCAPE, choices });
    expect([first.box(), second.box()]).toEqual([{ x: 500, y: 100, width: 600, height: 800 }, { x: 266.5 + 24, y: 124, width: Math.round((800 * 800) / 600), height: 800 }]);
  });

  it('keeps a resized panel\'s box in its shape, and opens the next book in the kind of box each view was left at', async () => {
    const { app, layers, settings, choices } = await view({ bookOnly: true, pageLayout: 'single' });
    const book = await openBook(layers, settings, { choices });
    const corner = book.frame().querySelector<HTMLElement>('.asi-panel__edge[data-edge="se"]')!;
    pointer(corner, 'pointerdown', { button: 0, pointerId: 1, clientX: 0, clientY: 0 });
    pointer(document, 'pointermove', { pointerId: 1, clientX: 0, clientY: -200 });
    pointer(document, 'pointerup', { pointerId: 1, clientX: 0, clientY: -200 });
    // No smaller than the smallest panel's 480 px of width, in the pages' shape.
    expect(book.box()).toEqual({ x: 500, y: 100, width: 480, height: 640 });
    expect(readPanelPrefs(app)).toMatchObject({ shapedHeight: 640, rect: { width: FIRST.width, height: FIRST.height } });
    act(() => book.handle().close());
    const again = await openBook(layers, settings, { key: 'book:2', choices });
    expect(again.box()).toEqual({ x: 500, y: 100, width: 480, height: 640 });
    act(() => again.handle().close());
    // A book never shown in Zen mode opens plain.
    const plain = await openBook(layers, settings, { key: 'book:3' });
    expect([plain.box().width, plain.box().height, shaped(plain)]).toEqual([FIRST.width, FIRST.height, false]);
  });
});

describe('Zen mode and the page layout, each book\'s own', () => {
  it('change one book\'s panel and leave the other open beside it as it was', async () => {
    const { layers, settings } = await view();
    const first = await openBook(layers, settings);
    const second = await openBook(layers, settings, { key: 'book:2' });
    const zenOf = (book: OpenBook): boolean => book.frame().querySelector('.asi-book-shell')?.hasAttribute('data-book-only') ?? false;
    act(() => first.frame().querySelector<HTMLButtonElement>(`[aria-label="${t('reader.bookOnly.on')}"]`)?.click());
    act(() => second.frame().querySelector<HTMLButtonElement>(`[aria-label="${t('book.layout.single')}"]`)?.click());
    expect([zenOf(first), zenOf(second), first.session.reader.store.getState().layout, second.session.reader.store.getState().layout]).toEqual([true, false, undefined, 'single']);
  });

  it('shows Zen mode by a leaf of its own, never the full size button\'s arrows, filled while on', async () => {
    const { layers, settings } = await view();
    const book = await openBook(layers, settings);
    const icon = (label: string): string | null => book.frame().querySelector(`[aria-label="${label}"] svg`)?.getAttribute('class') ?? null;
    const full = icon(t('panel.full'));
    expect([icon(t('reader.bookOnly.on')), full === null]).toEqual(['lucide lucide-leaf', false]);
    act(() => book.frame().querySelector<HTMLButtonElement>(`[aria-label="${t('reader.bookOnly.on')}"]`)?.click());
    const zenButton = book.frame().querySelector(`[aria-label="${t('reader.bookOnly.off')}"]`);
    expect([zenButton?.getAttribute('aria-pressed'), zenButton?.querySelector('svg')?.getAttribute('class')]).toEqual(['true', 'lucide lucide-leaf']);
  });

  it('come back with the book that kept them, and a book never shown otherwise opens plain on two pages', async () => {
    const { layers, settings } = await view();
    const book = await openBook(layers, settings, { choices: { bookOnly: true, pageLayout: 'single' } });
    const plain = await openBook(layers, settings, { key: 'book:2' });
    expect([shaped(book), shaped(plain), plain.session.reader.store.getState().zen, book.box().width]).toEqual([true, false, undefined, 600]);
  });
});
