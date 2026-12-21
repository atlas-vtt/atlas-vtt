// @vitest-environment jsdom
import React, { act } from 'react';
import { App, type Plugin } from 'obsidian';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { MotionGlobalConfig } from 'framer-motion';
import { AtlasWatch } from '../../src/atlas/atlas';
import { bookProvider, PROVIDER_ID, type ImporterProvider } from '../../src/atlas/bookProvider';
import { BookSync } from '../../src/atlas/bookSync';
import { BookLibrary } from '../../src/library/BookLibrary';
import { Covers } from '../../src/library/covers';
import { PANEL_PREFS_KEY } from '../../src/panels/panelPrefs';
import { Importer, type ImporterParts } from '../../src/plugin/Importer';
import type { ImporterSettings } from '../../src/plugin/importerSettings';
import { book } from '../scanJob/bookSaveSupport';
import { storeOn } from '../scanJob/scanJobFixtures';
import { noJobs, pdfVault } from '../library/librarySupport';
import { atlasDisk, atlasStandIn, type AtlasStandIn } from '../support/atlasApi';
import { unloadAfterTest } from '../support/unloadAfterTest';
import '../support/panelDom';

// The book's own screens need a laid out page and a job; which book a panel shows is what counts here.
vi.mock('../../src/ui/panel/BookShell', () => ({ BookShell: (): React.JSX.Element => React.createElement('p', { className: 'where' }, 'book') }));

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);
beforeAll(() => { MotionGlobalConfig.skipAnimations = true; });
afterAll(() => { MotionGlobalConfig.skipAnimations = false; });
afterEach(() => document.body.replaceChildren());

const A = 'a'.repeat(64);
const B = 'b'.repeat(64);

/** Obsidian with Atlas of `stand` installed, and Atlas's announcements to make. */
function obsidianWith(stand: AtlasStandIn): { app: App; fire: (name: string, data?: unknown) => void; install: (next: AtlasStandIn) => void } {
  const listeners = new Map<string, Set<(data?: unknown) => void>>();
  const app = new App();
  const registry = { plugins: { 'atlas-vtt': { api: stand.api } as { api: unknown } } };
  Reflect.set(app, 'plugins', registry);
  app.workspace = {
    on: (name: string, listener: (data?: unknown) => void) => {
      listeners.set(name, (listeners.get(name) ?? new Set()).add(listener));
      return listener;
    },
    offref: (listener: (data?: unknown) => void) => listeners.forEach((each) => each.delete(listener)),
  } as unknown as App['workspace'];
  // A book's page opens its PDF from Obsidian's vault, which holds none here: the page shows the PDF missing.
  app.vault = { getFileByPath: () => null } as unknown as App['vault'];
  app.saveLocalStorage(PANEL_PREFS_KEY, { mode: 'floating', rect: null });
  return {
    app,
    fire: (name, data) => act(() => listeners.get(name)?.forEach((listener) => listener(data))),
    install: (next) => { registry.plugins['atlas-vtt'] = { api: next.api }; },
  };
}

/**
 * The importer as `main.ts` puts it together over Atlas of `stand`: a library of two books (one whose PDF lies in the
 * vault, one with none), the importer and its panels, and the sync that hands the books to Atlas; `shownFirst` is a book
 * the user opens before the first sync is through.
 */
async function importerOver(stand: AtlasStandIn, shownFirst: string | null = null) {
  const obsidian = obsidianWith(stand);
  const books = storeOn();
  await books.drafts.write({ ...book(), pdf: { ...book().pdf, sha256: A, vaultPath: 'Books/Deep Dwellers.pdf' } });
  await books.drafts.write({ ...book(), pdf: { ...book().pdf, sha256: B, fileName: 'Sky Lords.pdf' } });
  const covers = new Covers(books.covers);
  const library = new BookLibrary({ books, covers, sessions: noJobs(), vault: () => pdfVault({ 'Books/Deep Dwellers.pdf': 'the bestiary' }), coverOf: async (_sha, data) => data });
  await library.load();
  const atlas = new AtlasWatch(obsidian.app);
  const plugin = { app: obsidian.app, manifest: { version: '1.0.0' } } as unknown as Plugin;
  const importer = new Importer(plugin, { sessions: noJobs(), library, covers, atlas, settings: {} as ImporterSettings } as ImporterParts);
  const sync = new BookSync({ library, coverPath: (sha256) => covers.path(sha256), atlas, provider: bookProvider(importer), names: importer.atlasNames });
  const stop = sync.start();
  atlas.start();
  unloadAfterTest(importer, stop, library, atlas);
  if (shownFirst) await importer.showBook(shownFirst);
  await sync.idle();
  return { ...obsidian, importer, library, sync, stop, store: books };
}

const settle = (): Promise<void> => act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)));

/**
 * Waits until what `user` did has shown, Atlas's names with it: a book it showed is in its panel, the page in it has
 * found the book's PDF (which changes the library), the sync has handed in what changed and read the names the panel
 * asked for as it showed or as the stash opened, and React has drawn them.
 */
async function shownAfter({ importer, sync }: { importer: Importer; sync: BookSync }, user: () => void): Promise<void> {
  const settled = (method: 'showBook' | 'openBook'): (() => Promise<unknown>) => {
    const calls = vi.spyOn(importer, method).mock.results;
    const before = calls.length;
    return () => Promise.all(calls.slice(before).map((call) => call.value));
  };
  const [shown, opened] = [settled('showBook'), settled('openBook')];
  user();
  // The page mounts as React draws the panel: its book is opened once this act is through.
  await act(() => shown());
  await act(async () => {
    await opened();
    await sync.idle();
  });
}

/** The books shown in the importer's panels over Atlas's view, by their names. */
function panelNames(stand: AtlasStandIn): (string | null)[] {
  return [...stand.overlay()?.querySelectorAll('.asi-panel') ?? []].map((frame) => frame.getAttribute('aria-label'));
}

describe('the importer\'s books on Atlas\'s Books tab', () => {
  it('are handed to Atlas once Atlas offers books, then only a book that changed, and the provider is taken back on unload', async () => {
    const stand = atlasStandIn();
    const { sync, stop, library } = await importerOver(stand);
    expect([stand.books.provider()?.id, stand.books.upserts.map((each) => each.id).sort()]).toEqual([PROVIDER_ID, [A, B]]);
    expect(stand.books.held.get(A)).toMatchObject({ name: 'Deep Dwellers', collectionId: 'c1', pdfPath: 'Books/Deep Dwellers.pdf', provider: PROVIDER_ID });

    // A's cover is drawn from its PDF after the library is read: Atlas shows it, so A goes in again with it.
    await vi.waitFor(() => expect(stand.books.held.get(A)?.coverPath).toMatch(/covers\/a+\.png$/));
    const before = stand.books.upserts.length;
    await library.place(B, 'c3');
    await sync.idle();
    expect(stand.books.upserts.slice(before).map((each) => [each.id, each.collectionId])).toEqual([[B, 'c3']]);
    stop();
    expect(stand.books.provider()).toBeNull();
  });

  it('are handed to Atlas again when Atlas loads anew, and not while it is away', async () => {
    const first = atlasStandIn();
    const { fire, install, sync } = await importerOver(first);
    fire('atlas-vtt:api-unload');
    expect(first.books.provider()).toBeNull();
    const second = atlasStandIn();
    install(second);
    fire('atlas-vtt:api-ready', second.api);
    await sync.idle();
    expect([second.books.provider()?.id, second.books.upserts.map((each) => each.id).sort()]).toEqual([PROVIDER_ID, [A, B]]);
  });

  it('open from Atlas in the importer\'s own panel over Atlas\'s view, under the name Atlas gives them', async () => {
    const stand = atlasStandIn();
    const rig = await importerOver(stand);
    await stand.books.rename(A, 'My bestiary');
    // The panel asks for Atlas's names anew as it shows: Atlas tells the importer nothing of a rename.
    await shownAfter(rig, () => stand.books.provider()?.open(A));
    expect([panelNames(stand), stand.closes.count]).toEqual([['My bestiary'], 1]);
  });

  it('take the name the user gave a book on the Books tab while its panel was open, as the stash opens and as the panel comes out of it', async () => {
    const stand = atlasStandIn();
    const rig = await importerOver(stand);
    const layer = (): HTMLElement => stand.overlay()!;
    const click = (selector: string) => (): void => act(() => layer().querySelector<HTMLButtonElement>(selector)?.click());
    await shownAfter(rig, () => stand.books.provider()?.open(A));
    await shownAfter(rig, () => stand.books.provider()?.open(B));
    expect(panelNames(stand)[0]).toBe('Deep Dwellers');
    for (const stash of layer().querySelectorAll<HTMLButtonElement>('.asi-panel__buttons button[aria-label="Stash (M)"]')) act(() => stash.click());
    // Atlas tells the importer nothing of a rename.
    await stand.books.rename(A, 'My bestiary');
    await rig.sync.idle();
    await settle();
    // Stashed first, the book lies under the other.
    const card = (): string | null | undefined => layer().querySelectorAll('.asi-stash__face')[1]?.getAttribute('aria-label');
    expect(card()).toBe('Deep Dwellers');
    await shownAfter(rig, click('.asi-stash__heap'));
    expect(card()).toBe('My bestiary');
    await stand.books.rename(A, 'The bestiary');
    await shownAfter(rig, () => act(() => layer().querySelectorAll<HTMLButtonElement>('.asi-stash__face')[1]?.click()));
    expect(panelNames(stand)[0]).toBe('The bestiary');
  });

  it('name a book\'s panel shown before the first sync as Atlas names the book once that sync is through', async () => {
    // Renamed on the Books tab in an earlier session: the name is in Atlas's books file.
    const disk = atlasDisk();
    disk.books.custom.set(A, 'My bestiary');
    const stand = atlasStandIn({ disk });
    stand.books.held.set(A, { id: A, name: 'Deep Dwellers', collectionId: 'c1', tags: [], coverPath: null, pdfPath: 'Books/Deep Dwellers.pdf', provider: PROVIDER_ID });
    await importerOver(stand, A);
    await settle();
    expect(panelNames(stand)).toEqual(['My bestiary']);
  });

  it('open at a link\'s place in the importer\'s own panel, through the provider\'s openAt, which Atlas does not call yet', async () => {
    const stand = atlasStandIn();
    const { importer } = await importerOver(stand);
    const shown = vi.spyOn(importer.bookOverlay, 'show');
    expect(stand.books.provider()?.openAt).toBeUndefined();
    bookProvider(importer).openAt?.(A, 'page=3');
    await settle();
    // A link's page counts from 1, a place's from 0.
    expect(shown).toHaveBeenCalledWith(A, expect.objectContaining({ page: 2 }));
    expect(panelNames(stand)).toEqual(['Deep Dwellers']);
  });

  it('follow a book Atlas placed anew on registering the importer, its collection gone while the importer was away', async () => {
    const stand = atlasStandIn();
    stand.books.held.set(A, { id: A, name: 'Deep Dwellers', collectionId: 'gone', tags: [], coverPath: null, pdfPath: 'Books/Deep Dwellers.pdf', provider: PROVIDER_ID });
    const { sync, store } = await importerOver(stand);
    await vi.waitFor(() => expect(store.entry(A)?.collectionId).toBe('c1'));
    await sync.idle();
    expect(stand.books.held.get(A)?.collectionId).toBe('c1');
    expect(stand.books.upserts.filter((each) => each.id === A).every((each) => each.collectionId === null)).toBe(true);
  });

  it.each([
    ['Atlas\'s open', (provider: ImporterProvider) => provider.open(B)],
    ['a link\'s openAt', (provider: ImporterProvider) => provider.openAt?.(B, 'page=3')],
  ])('open a book whose PDF is missing by %s in its panel, which says so and finds the PDF', async (_, open) => {
    const stand = atlasStandIn();
    const { importer, library } = await importerOver(stand);
    await library.whereIs(B);
    const find = vi.spyOn(importer, 'findPdf').mockImplementation(() => undefined);
    act(() => open(bookProvider(importer)));
    await settle();
    const missing = stand.overlay()?.querySelector('.asi-library-missing');
    expect([panelNames(stand), missing?.querySelector('h2')?.textContent, find.mock.calls.length]).toEqual([['Sky Lords'], 'This book\'s PDF is not in the vault', 0]);
    act(() => [...missing?.querySelectorAll('button') ?? []].find((button) => button.textContent === 'Find PDF')?.click());
    expect(find.mock.calls).toEqual([[{ sha256: B, title: 'Sky Lords' }]]);
  });

  it('take Atlas\'s add and drop for a collection, follow a book Atlas moved, and forget a book Atlas forgot', async () => {
    const stand = atlasStandIn();
    const { importer, sync, store } = await importerOver(stand);
    const add = vi.spyOn(importer, 'addToAtlas').mockImplementation(() => undefined);
    const addBook = vi.spyOn(importer, 'addBook').mockResolvedValue(undefined);
    const provider = stand.books.provider()!;
    provider.add('c1');
    const pdf = new File(['%PDF'], 'Deep Dwellers.pdf', { type: 'application/pdf' });
    provider.drop(pdf, 'c1');
    expect([add.mock.calls, addBook.mock.calls]).toEqual([[['c1']], [[pdf, 'c1']]]);

    // The user moves the book on Atlas's Books tab, and Atlas tells the importer.
    stand.books.move(A, 'c3');
    await vi.waitFor(() => expect(store.entry(A)?.collectionId).toBe('c3'));
    await sync.idle();
    expect(stand.books.held.get(A)?.collectionId).toBe('c3');

    provider.open(A);
    await settle();
    expect(panelNames(stand)).toEqual(['Deep Dwellers']);
    await act(() => provider.forget(A));
    await sync.idle();
    expect([store.entry(A) ?? null, panelNames(stand), [...stand.books.held.keys()]]).toEqual([null, [], [B]]);
  });
});
