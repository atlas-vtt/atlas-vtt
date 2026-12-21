import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { act } from 'react';
import { App } from 'obsidian';
import '../../styles/importer.scss';
import { AtlasBookNames } from '../../src/atlas/atlasBookNames';
import { assetManagerOf, viewsOf } from '../../src/atlas/atlasViews';
import { BookSessions } from '../../src/book/BookSessions';
import type { BookSession } from '../../src/book/BookSession';
import type { Covers } from '../../src/library/covers';
import type { BookLibrary } from '../../src/library/BookLibrary';
import { libraryBooks, liveOf } from '../../src/library/libraryModel';
import { PanelLayers } from '../../src/panels/PanelLayers';
import { PANEL_PREFS_KEY } from '../../src/panels/panelPrefs';
import { BookOverlay, type OverlayImporter } from '../../src/plugin/BookOverlay';
import { ImporterSettings } from '../../src/plugin/importerSettings';
import { t } from '../../src/i18n';
import { atlasWith, memoryAdapter, memoryApp } from '../scanJob/scanFixtures';
import { atlasSource, memoryLastSystem, storeOn, TEXTS } from '../scanJob/scanJobFixtures';
import { atlasStandIn } from '../support/atlasApi';
import { box } from '../support/bookOnlyPanel';
import { pageWorkers, THEMES } from '../support/toolBook';

/**
 * Two views of one book side by side in the real panel layer and overlay, in a real browser: Ctrl+click on a contents
 * entry opens a second view quietly numbered in its header while the first stays put; each keeps its own page and zoom;
 * a highlight made by selecting text in one appears live in the other; and closing the first promotes the second to own
 * the book's remembered page and layout and drops its number.
 */

const OUTLINE = [
  { title: 'Arrival', page: 3, top: null, children: [] },
  { title: 'Vault of Glass', page: 7, top: null, children: [] },
];

interface Rig {
  readonly job: BookSession;
  readonly overlay: BookOverlay;
  readonly dispose: () => Promise<void>;
}

let rig: Rig | null = null;

beforeAll(async () => {
  await page.viewport(1920, 960);
});

afterEach(async () => {
  await rig?.dispose();
  rig = null;
});

const wait = (ms: number): Promise<void> => act(async () => new Promise((resolve) => setTimeout(resolve, ms)));

async function openOverlayBook(): Promise<Rig> {
  document.body.style.cssText = `margin: 0; background: #1e1e1e; ${THEMES.dark}`;
  const hostEl = document.body.appendChild(document.createElement('div'));
  hostEl.style.cssText = 'position: fixed; inset: 0;';
  const stand = atlasStandIn();
  const app = new App();
  app.workspace = { on: () => ({}), offref: () => undefined } as unknown as App['workspace'];
  app.saveLocalStorage(PANEL_PREFS_KEY, { mode: 'floating', rect: { x: 24, y: 40, width: 900, height: 840 } });
  const views = { overlayHost: () => Promise.resolve({ el: hostEl, onGone: () => () => undefined, setModal: () => undefined }) };
  const atlas = atlasWith({ views: viewsOf({ views } as never), assetManager: assetManagerOf(stand.api as never) });
  const vault = memoryApp();
  const sessions = new BookSessions({
    app: vault.app,
    workers: await pageWorkers([], [], 0, OUTLINE),
    ...TEXTS,
    books: storeOn(memoryAdapter()),
    atlas: atlasSource(atlas, { app: vault.app }),
    stampOf: () => null,
    unopened: () => undefined,
    lastSystem: memoryLastSystem(),
    extracts: false,
  });
  const settings = new ImporterSettings({ loadData: () => Promise.resolve({ pageTurnAnimation: false, pageTurnSound: false }), saveData: () => Promise.resolve() });
  await settings.load();
  const sha = 'a'.repeat(64);
  const job = await sessions.probe('Field Guide.pdf', { kind: 'vault', path: 'Books/Field Guide.pdf' }, () => Promise.resolve(new TextEncoder().encode(sha).buffer as ArrayBuffer), sha);
  if (!job) throw new Error('Book did not open.');
  job.reader.edit({ type: 'view', page: 3 });
  job.reader.edit({ type: 'layout', layout: 'single' });
  const books = libraryBooks({ entries: new Map(), live: [liveOf(job)], places: new Map(), covers: new Set() });
  const library = { subscribe: () => () => undefined, getSnapshot: () => ({ loaded: true, books }), flush: () => Promise.resolve() } as unknown as BookLibrary;
  const covers = { subscribe: () => () => undefined, getSnapshot: () => new Set<string>(), src: () => '' } as unknown as Covers;
  const importer: OverlayImporter = {
    app, settings, pickPdf: () => undefined, library, sessions, covers,
    openBook: () => Promise.resolve(job), findPdf: () => undefined, openBooks: () => undefined, atlasNames: new AtlasBookNames(),
  };
  const overlay = new BookOverlay(app, importer, new PanelLayers(app, () => atlas));
  await overlay.show(sha);
  await wait(800);
  return {
    job,
    overlay,
    dispose: async () => {
      act(() => overlay.closeAll());
      await wait(100);
      await job.reader.close();
      await act(async () => sessions.dispose());
      document.body.replaceChildren();
    },
  };
}

const frames = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('.asi-panel')];
const titleOf = (frame: HTMLElement): string => frame.querySelector('.asi-scan__file')?.textContent ?? '';
const pageOf = (frame: HTMLElement): string | null => frame.querySelector('.asi-reader-page')?.getAttribute('data-reader-page') ?? null;
const pageWidth = (frame: HTMLElement): number => {
  const sheet = frame.querySelector('.asi-reader-page');
  if (!sheet) return 0;
  const [left, , right] = box(sheet);
  return Math.round(right - left);
};

describe('two views of one book side by side', () => {
  it('opens a second view on Ctrl+click of a contents entry, keeps page and zoom independent, shares highlights live, and promotes the second on close', async () => {
    rig = await openOverlayBook();
    const [first] = frames();
    if (!first) throw new Error('First view did not open.');

    // Ctrl+click on a contents entry opens a second view at page 7 while the first stays on page 3.
    const entry = [...first.querySelectorAll<HTMLButtonElement>('.asi-reader-side__tree button.asi-reader-side__row')].find((each) => each.textContent?.includes('Vault of Glass'));
    if (!entry) throw new Error('No contents entry.');
    act(() => void entry.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true })));
    await wait(900);

    const both = frames();
    expect(both.length).toBe(2);
    const second = both[1]!;
    // Place the two panels side by side so both are clearly visible and clickable.
    first.style.left = '20px';
    second.style.left = '960px';
    const openedState = [titleOf(first), titleOf(second), pageOf(first), pageOf(second), rig.job.reader.store.getState().page];

    // Independent zoom and page: zoom in and turn page in the second view without affecting the first or the book's record.
    const width1Before = pageWidth(first);
    const width2Before = pageWidth(second);
    await userEvent.click(second.querySelector<HTMLButtonElement>(`[aria-label="${t('book.zoomIn')}"]`)!);
    await userEvent.click(second.querySelector<HTMLButtonElement>(`[aria-label="${t('book.nextPage')}"]`)!);
    await wait(700);
    const independent = [
      pageOf(first),
      pageOf(second),
      pageWidth(first) === width1Before,
      pageWidth(second) > width2Before + 40,
      rig.job.reader.store.getState().page,
    ];

    // Live shared highlight: turn the first view to page 8 too, select text on it, and click yellow in the popover.
    for (let step = 0; step < 5; step++) await userEvent.click(first.querySelector<HTMLButtonElement>(`[aria-label="${t('book.nextPage')}"]`)!);
    await wait(700);
    expect([pageOf(first), pageOf(second)]).toEqual(['8', '8']);
    const sheet1 = first.querySelector<HTMLElement>('.asi-reader-page[data-reader-page="8"]');
    if (!sheet1) throw new Error('Page 8 missing in first view.');
    await userEvent.hover(sheet1);
    await wait(400);
    const span = sheet1.querySelector<HTMLElement>('.asi-reader-text__span');
    if (!span) throw new Error('Text layer did not mount on page 8.');
    const [sx0, sy0, sx1, sy1] = box(span);
    const midY = (sy0 + sy1) / 2;
    await userEvent.pointer([
      { coords: { x: sx0 + 2, y: midY } },
      { keys: '[MouseLeft>]' },
      { coords: { x: sx1 - 2, y: midY } },
      { keys: '[/MouseLeft]' },
    ]);
    await wait(400);
    const swatch = first.querySelector<HTMLButtonElement>('.asi-reader-popover .asi-reader-popover__color[data-color="yellow"]');
    if (!swatch) throw new Error('Selection popover did not open.');
    await userEvent.click(swatch);
    await wait(400);
    const sharedMarks = [
      first.querySelectorAll('.asi-reader-page[data-reader-page="8"] .asi-reader-mark').length,
      second.querySelectorAll('.asi-reader-page[data-reader-page="8"] .asi-reader-mark').length,
    ];

    // Closing the first view promotes the second to own the book's remembered page and layout and drops its number.
    await userEvent.click(second.querySelector<HTMLButtonElement>(`[aria-label="${t('book.nextPage')}"]`)!);
    await userEvent.click(second.querySelector<HTMLButtonElement>(`[aria-label="${t('book.layout.spread')}"]`)!);
    await wait(500);
    const beforeClose = [rig.job.reader.store.getState().page, rig.job.reader.store.getState().layout];
    await userEvent.click(first.querySelector<HTMLButtonElement>('.asi-panel__close')!);
    for (let tries = 0; tries < 60 && frames().length > 1; tries++) await wait(50);
    await wait(300);
    const afterClose = [frames().length, titleOf(second), rig.job.reader.store.getState().page, rig.job.reader.store.getState().layout];

    expect({ openedState, independent, sharedMarks, beforeClose, afterClose }).toEqual({
      openedState: ['Field Guide', t('panel.viewName', { name: 'Field Guide', number: 2 }), '3', '7', 3],
      independent: ['3', '8', true, true, 3],
      sharedMarks: [1, 1],
      beforeClose: [8, 'single'],
      afterClose: [1, 'Field Guide', 9, 'spread'],
    });
  });

  it('shows both views of one book as distinct cards when stashed', async () => {
    rig = await openOverlayBook();
    rig.overlay.openView(rig.job.sha256, { page: 7, top: null, rect: null, color: null });
    await wait(800);
    const both = frames();
    expect(both.length).toBe(2);
    // Stash the front view first so the first view's button is uncovered.
    for (const frame of [...both].reverse()) {
      await userEvent.click(frame.querySelector<HTMLButtonElement>(`[aria-label="${t('panel.stashKey', { key: 'M' })}"]`)!);
      await wait(400);
    }
    await wait(500);
    const heap = document.querySelector<HTMLButtonElement>('.asi-stash__heap');
    if (!heap) throw new Error('No stash heap.');
    await userEvent.click(heap);
    await wait(500);
    const cards = [...document.querySelectorAll<HTMLButtonElement>('.asi-stash__face')].map((face) => face.getAttribute('aria-label')).sort();
    expect(cards).toEqual(['Field Guide', t('panel.viewName', { name: 'Field Guide', number: 2 })]);
  });
});
