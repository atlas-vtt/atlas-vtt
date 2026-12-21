import { act } from 'react';
import { App } from 'obsidian';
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
import { atlasWith, memoryAdapter, memoryApp } from '../scanJob/scanFixtures';
import { atlasSource, memoryLastSystem, storeOn, TEXTS } from '../scanJob/scanJobFixtures';
import type { App as StandInApp, Scope as StandInScope } from '../mocks/obsidian';
import { atlasStandIn } from './atlasApi';
import { pageWorkers, THEMES } from './toolBook';

/**
 * A book shown by the real overlay in the real panel layer, for browser tests: its views open and close as Atlas's
 * panels do, and the keys pressed reach them as Obsidian's keymap hands them on, to the scope pushed last (a view's,
 * while the focus is in it), whose handler returning `false` prevents the key's default. `heard` are the keys that
 * reached the window unprevented, as Atlas's map shortcuts would take them.
 */
export interface OverlayBook {
  readonly job: BookSession;
  readonly overlay: BookOverlay;
  readonly heard: string[];
  readonly dispose: () => Promise<void>;
}

/**
 * As Obsidian's keymap asks a scope for a key: the first handler of its modifiers and key ends the search, and its
 * `false` prevents the key's default; with none, the scope it was made under is asked.
 */
function handleKey(scope: StandInScope | undefined, event: KeyboardEvent): unknown {
  if (!scope) return undefined;
  const held = [event.ctrlKey || event.metaKey ? 'Mod' : '', event.altKey ? 'Alt' : '', event.shiftKey ? 'Shift' : ''].filter(Boolean).sort().join(',');
  const handler = scope.keys.find((each) => [...each.modifiers].sort().join(',') === held && each.key.toLowerCase() === event.key.toLowerCase());
  return handler ? handler.func(event) : handleKey(scope.parent, event);
}

const wait = (ms: number): Promise<void> => act(async () => new Promise((resolve) => setTimeout(resolve, ms)));

/** The book open at `page`, one page at a time, its views in Zen mode where `zen`, its PDF in the vault. */
export async function openOverlayBook({ page = 3, zen = false }: { page?: number; zen?: boolean } = {}): Promise<OverlayBook> {
  document.body.style.cssText = `margin: 0; background: #1e1e1e; ${THEMES.dark}`;
  const hostEl = document.body.appendChild(document.createElement('div'));
  hostEl.style.cssText = 'position: fixed; inset: 0;';
  const stand = atlasStandIn();
  const app = new App();
  app.workspace = { on: () => ({}), offref: () => undefined } as unknown as App['workspace'];
  app.vault = { getFileByPath: (path: string) => ({ path }) } as unknown as App['vault'];
  app.fileManager = { generateMarkdownLink: (file: { path: string }, _from: string, subpath: string, alias: string) => `[[${file.path}${subpath}|${alias}]]` } as unknown as App['fileManager'];
  app.saveLocalStorage(PANEL_PREFS_KEY, { mode: 'floating', rect: { x: 24, y: 40, width: 900, height: 840 } });
  const views = { overlayHost: () => Promise.resolve({ el: hostEl, onGone: () => () => undefined, setModal: () => undefined }) };
  const atlas = atlasWith({ views: viewsOf({ views } as never), assetManager: assetManagerOf(stand.api as never) });
  const vault = memoryApp();
  const sessions = new BookSessions({
    app: vault.app, workers: await pageWorkers([], []), ...TEXTS, books: storeOn(memoryAdapter()), atlas: atlasSource(atlas, { app: vault.app }),
    stampOf: () => null, unopened: () => undefined, lastSystem: memoryLastSystem(), extracts: false,
  });
  const settings = new ImporterSettings({ loadData: () => Promise.resolve({ pageTurnAnimation: false, pageTurnSound: false }), saveData: () => Promise.resolve() });
  await settings.load();
  const sha = 'a'.repeat(64);
  const job = await sessions.probe('Field Guide.pdf', { kind: 'vault', path: 'Books/Field Guide.pdf' }, () => Promise.resolve(new TextEncoder().encode(sha).buffer as ArrayBuffer), sha);
  if (!job) throw new Error('Book did not open.');
  job.reader.edit({ type: 'view', page });
  job.reader.edit({ type: 'layout', layout: 'single' });
  job.reader.edit({ type: 'zen', zen });
  const books = libraryBooks({ entries: new Map(), live: [liveOf(job)], places: new Map(), covers: new Set() });
  const library = { subscribe: () => () => undefined, getSnapshot: () => ({ loaded: true, books }), flush: () => Promise.resolve() } as unknown as BookLibrary;
  const covers = { subscribe: () => () => undefined, getSnapshot: () => new Set<string>(), src: () => '' } as unknown as Covers;
  const importer: OverlayImporter = {
    app, settings, pickPdf: () => undefined, library, sessions, covers,
    openBook: () => Promise.resolve(job), findPdf: () => undefined, openBooks: () => undefined, atlasNames: new AtlasBookNames(),
  };
  const obsidian = app as unknown as StandInApp;
  const keymap = (event: KeyboardEvent): void => {
    if (handleKey(obsidian.keymap.scopes.at(-1) ?? obsidian.scope, event) === false) event.preventDefault();
  };
  const heard: string[] = [];
  const map = (event: KeyboardEvent): void => {
    if (!event.defaultPrevented) heard.push(event.key);
  };
  window.addEventListener('keydown', keymap, true);
  window.addEventListener('keydown', map);
  const overlay = new BookOverlay(app, importer, new PanelLayers(app, () => atlas));
  await overlay.show(sha);
  await wait(800);
  return {
    job, overlay, heard,
    dispose: async () => {
      window.removeEventListener('keydown', keymap, true);
      window.removeEventListener('keydown', map);
      act(() => overlay.closeAll());
      await wait(100);
      await job.reader.close();
      await act(async () => sessions.dispose());
      document.body.replaceChildren();
    },
  };
}
