// @vitest-environment jsdom
import React, { act } from 'react';
import { MotionGlobalConfig } from 'framer-motion';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { bookProvider } from '../../src/atlas/bookProvider';
import { booksOf } from '../../src/atlas/atlasBooks';
import { assetManagerOf, viewsOf } from '../../src/atlas/atlasViews';
import { PANEL_PREFS_KEY } from '../../src/panels/panelPrefs';
import { SetAsideNotices } from '../../src/plugin/setAsideNotices';
import { setAsideText } from '../../src/plugin/unopenedText';
import { newReaderRecord } from '../../src/read/readerRecord';
import { BookStore } from '../../src/store/bookStore';
import { pdfVault } from '../library/librarySupport';
import { Notice } from '../mocks/obsidian';
import { book } from '../scanJob/bookSaveSupport';
import { atlasWith, memoryAdapter } from '../scanJob/scanFixtures';
import { atlasSource, PLUGIN_DIR } from '../scanJob/scanJobFixtures';
import { atlasStandIn } from '../support/atlasApi';
import { bytes, importerRig, pdfApp, pdfWorkers, PAGES } from '../support/importerRig';
import { unloadAfterTest } from '../support/unloadAfterTest';
import '../support/panelDom';

/**
 * A book's bookmarks and highlights that cannot be read, along the app's path: the importer starts with the library
 * reading its books, and the GM opens the book from its card on Atlas's Books tab. The file is set aside as the book
 * opens and the GM is told once, as its panel shows it; one set aside as its PDF was looked at for nothing the GM sees
 * is told only as the GM opens the book, and never at start.
 */

vi.hoisted(() => {
  window.requestAnimationFrame = (draw: FrameRequestCallback): number => window.setTimeout(() => draw(performance.now()), 0);
  window.cancelAnimationFrame = (frame: number): void => window.clearTimeout(frame);
});

vi.mock('../../src/ui/panel/BookShell', () => ({ BookShell: (): React.JSX.Element => React.createElement('p', { className: 'shell' }) }));

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);
beforeAll(() => {
  MotionGlobalConfig.skipAnimations = true;
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterAll(() => {
  MotionGlobalConfig.skipAnimations = false;
  vi.restoreAllMocks();
});

const settle = (): Promise<void> => act(async () => {
  for (let turn = 0; turn < 10; turn++) await new Promise((resolve) => { window.setTimeout(resolve, 5); });
});

const BOOKS = { 'Books/Wardens Guide.pdf': 'a'.repeat(64), 'Books/Mire Atlas.pdf': 'b'.repeat(64) };
const [WARDENS, MIRE] = Object.values(BOOKS) as [string, string];

/** The importer as `main.ts` puts it together, over books whose reader records an earlier session wrote and a sync cut off. */
async function started(): Promise<{ readonly open: (sha256: string) => Promise<void>; readonly lookAt: (sha256: string) => Promise<void>; readonly close: () => Promise<void>; readonly aside: (sha256: string) => boolean }> {
  const adapter = memoryAdapter();
  const pdfs = new Map(Object.entries(BOOKS));
  const notices = new SetAsideNotices((pdf, part) => new Notice(setAsideText(part, pdf)));
  const store = new BookStore(adapter, PLUGIN_DIR, { setAside: notices.setAside });
  for (const [path, sha256] of pdfs) {
    const name = path.slice(path.lastIndexOf('/') + 1);
    await store.readers.write({ ...newReaderRecord({ ...book().pdf, sha256, fileName: name, vaultPath: path, pageCount: PAGES, byteLength: 64 }), bookmarks: [1] });
    const file = `${PLUGIN_DIR}/reader/${sha256}.json`;
    adapter.files.set(file, (adapter.files.get(file) ?? '').slice(0, 40));
  }
  const app = pdfApp(pdfs, async (path) => bytes(pdfs.get(path) ?? ''));
  app.saveLocalStorage(PANEL_PREFS_KEY, { mode: 'floating', rect: null });
  const stand = atlasStandIn();
  stand.views.open();
  const atlas = atlasSource(atlasWith({ books: booksOf(stand.api as never), views: viewsOf({ views: stand.api.views } as never), assetManager: assetManagerOf(stand.api as never) }));
  const rig = importerRig({ app, store, workers: pdfWorkers((_sha256, answer) => answer()), vault: pdfVault(BOOKS), atlas, stampOf: (path) => ({ path, size: 64, mtime: 1 }) });
  unloadAfterTest(rig.importer, rig.library, rig.sessions);
  const stop = notices.follow(rig.importer.bookOverlay.rests);
  const stopSync = rig.sync.start();
  unloadAfterTest(() => {
    stop();
    stopSync();
    rig.importer.bookOverlay.closeAll();
  });
  await act(async () => rig.library.load());
  await settle();
  const card = bookProvider(rig.importer);
  return {
    open: async (sha256) => {
      act(() => card.open(sha256));
      await settle();
    },
    lookAt: async (sha256) => {
      await act(async () => void (await rig.importer.openBook(sha256)));
      await settle();
    },
    close: async () => {
      act(() => rig.importer.bookOverlay.closeAll());
      await settle();
    },
    aside: (sha256) => adapter.files.has(`${PLUGIN_DIR}/reader/${sha256}.unreadable.json`),
  };
}

const told = (title: string): string => `The bookmarks and highlights of ${title} could not be read, perhaps written by a newer version of the importer. They were kept aside, and the book opens without them.`;

describe('bookmarks and highlights that cannot be read', () => {
  it('are told once, as the book opened from its card shows, and never at start', async () => {
    Notice.shown.length = 0;
    const importer = await started();
    expect(Notice.shown).toEqual([]);
    await importer.open(WARDENS);
    expect([importer.aside(WARDENS), Notice.shown]).toEqual([true, [told('Wardens Guide')]]);
    await importer.close();
    await importer.open(WARDENS);
    expect(Notice.shown).toEqual([told('Wardens Guide')]);
  });

  it('set aside as the book\'s PDF is looked at for nothing the GM sees, are told only as the GM opens the book', async () => {
    Notice.shown.length = 0;
    const importer = await started();
    await importer.lookAt(MIRE);
    expect([importer.aside(MIRE), Notice.shown]).toEqual([true, []]);
    await importer.open(MIRE);
    await importer.close();
    await importer.open(MIRE);
    expect(Notice.shown).toEqual([told('Mire Atlas')]);
  });
});
