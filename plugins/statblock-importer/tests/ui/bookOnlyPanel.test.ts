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
import { PanelProvider } from '../../src/ui/panel/PanelContext';
import { atlasView, layersOver, page, workspaceOf } from '../panels/panelHarness';
import { pointer } from '../panels/render';
import { memoryReader } from '../read/readerFixtures';
import { bookPdf } from '../scanJob/scanFixtures';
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

function bookSession(pageSize: { width: number; height: number }, extracts: boolean): BookSession {
  const draft = draftOf(bookPdf('f00d', 'Book.pdf', 12), [], { templateId: null, createMode: 'new', folder: 'Book' });
  return sessionStandIn({
    extracts,
    reader: memoryReader(draft.pdf, newReaderRecord(draft.pdf)),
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
async function openBook(layers: PanelLayers, settings: ImporterSettings, { key = 'book:1', pageSize = PORTRAIT, extracts = true } = {}): Promise<OpenBook> {
  const session = bookSession(pageSize, extracts);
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

async function view(settingsData: unknown = {}) {
  const { app } = workspaceOf('floating');
  const { stand } = await atlasView();
  return { app, layers: layersOver(app, stand), settings: await settingsWith(settingsData) };
}

const shaped = (book: OpenBook): boolean => book.frame().hasAttribute('data-shaped');
const toolButton = (book: OpenBook, label: string): HTMLButtonElement | null => book.frame().querySelector<HTMLButtonElement>(`.asi-reader-tools [aria-label="${label}"]`);
const middle = ({ x, y, width, height }: Rect): [number, number] => [x + width / 2, y + height / 2];

describe('book only, in the panel layer', () => {
  it('fits the panel to two pages and the spine at its height around its middle, and gives its box back as it ends', async () => {
    const { layers, settings } = await view();
    const book = await openBook(layers, settings);
    expect([book.box(), shaped(book)]).toEqual([FIRST, false]);
    act(() => settings.setBookOnly(true));
    expect([book.box(), shaped(book)]).toEqual([{ x: 198, y: 100, width: 2 * 600 + 4, height: 800 }, true]);
    act(() => settings.setBookOnly(false));
    expect([book.box(), shaped(book)]).toEqual([FIRST, false]);
  });

  it('fits one page as the layout changes to it, at the same height around the same middle, and leaves for the first box', async () => {
    const { layers, settings } = await view({ bookOnly: true });
    const book = await openBook(layers, settings);
    act(() => settings.setPageLayout('single'));
    expect(book.box()).toEqual({ x: 500, y: 100, width: 600, height: 800 });
    act(() => settings.setPageLayout('spread'));
    expect(book.box()).toEqual({ x: 198, y: 100, width: 1204, height: 800 });
    act(() => settings.setBookOnly(false));
    expect(book.box()).toEqual(FIRST);
  });

  it('comes back to its box after full screen and the stash, and leaves the full panel unshaped', async () => {
    const { layers, settings } = await view({ bookOnly: true });
    const book = await openBook(layers, settings);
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
    const { layers, settings } = await view({ bookOnly: true });
    const book = await openBook(layers, settings, { extracts: false });
    const before = book.box();
    act(() => toolButton(book, t('reader.tool.tokens'))?.click());
    expect([book.frame().dataset.mode, book.frame().querySelector('.tokens') !== null, book.box(), shaped(book)]).toEqual(['floating', true, FIRST, false]);
    act(() => toolButton(book, t('reader.tool.tokens'))?.click());
    expect([book.box(), shaped(book), book.frame().querySelector('.tokens')]).toEqual([before, true, null]);
  });

  it('leaves the shape for statblock extraction, which shows over the whole view, and comes back to it as extraction goes', async () => {
    const { layers, settings } = await view({ bookOnly: true });
    const book = await openBook(layers, settings);
    const before = book.box();
    act(() => toolButton(book, t('reader.tool.statblocks'))?.click());
    expect([book.frame().dataset.mode, book.frame().querySelector('.extract') !== null]).toEqual(['full', true]);
    act(() => book.handle().setMode('floating'));
    expect([book.box(), shaped(book)]).toEqual([FIRST, false]);
    act(() => toolButton(book, t('reader.tool.statblocks'))?.click());
    expect([book.box(), shaped(book)]).toEqual([before, true]);
  });

  it('gives a box of the size it had before around where the panel was moved to, as it ends', async () => {
    const { layers, settings } = await view({ bookOnly: true, pageLayout: 'single' });
    const book = await openBook(layers, settings);
    const header = book.frame().querySelector<HTMLElement>('[data-atlas-panel-drag]')!;
    pointer(header, 'pointerdown', { button: 0, pointerId: 1, clientX: 0, clientY: 0 });
    pointer(document, 'pointermove', { pointerId: 1, clientX: -300, clientY: 50 });
    pointer(document, 'pointerup', { pointerId: 1, clientX: -300, clientY: 50 });
    const moved = book.box();
    expect(moved).toEqual({ x: 200, y: 150, width: 600, height: 800 });
    act(() => settings.setBookOnly(false));
    expect([book.box().width, book.box().height, middle(book.box())]).toEqual([FIRST.width, FIRST.height, [500, 550]]);
  });

  it('opens a second book in its own pages\' shape', async () => {
    const { layers, settings } = await view({ bookOnly: true, pageLayout: 'single' });
    const first = await openBook(layers, settings);
    const second = await openBook(layers, settings, { key: 'book:2', pageSize: LANDSCAPE });
    expect([first.box(), second.box()]).toEqual([{ x: 500, y: 100, width: 600, height: 800 }, { x: 266.5 + 24, y: 124, width: Math.round((800 * 800) / 600), height: 800 }]);
  });

  it('keeps a resized panel\'s box in its shape, and opens the next book in the kind of box each view was left at', async () => {
    const { app, layers, settings } = await view({ bookOnly: true, pageLayout: 'single' });
    const book = await openBook(layers, settings);
    const corner = book.frame().querySelector<HTMLElement>('.asi-panel__edge[data-edge="se"]')!;
    pointer(corner, 'pointerdown', { button: 0, pointerId: 1, clientX: 0, clientY: 0 });
    pointer(document, 'pointermove', { pointerId: 1, clientX: 0, clientY: -200 });
    pointer(document, 'pointerup', { pointerId: 1, clientX: 0, clientY: -200 });
    // No smaller than the smallest panel's 480 px of width, in the pages' shape.
    expect(book.box()).toEqual({ x: 500, y: 100, width: 480, height: 640 });
    expect(readPanelPrefs(app)).toMatchObject({ shapedHeight: 640, rect: { width: FIRST.width, height: FIRST.height } });
    act(() => book.handle().close());
    const again = await openBook(layers, settings, { key: 'book:2' });
    expect(again.box()).toEqual({ x: 500, y: 100, width: 480, height: 640 });
    act(() => settings.setBookOnly(false));
    act(() => again.handle().close());
    const plain = await openBook(layers, settings, { key: 'book:3' });
    expect([plain.box().width, plain.box().height, shaped(plain)]).toEqual([FIRST.width, FIRST.height, false]);
  });
});
