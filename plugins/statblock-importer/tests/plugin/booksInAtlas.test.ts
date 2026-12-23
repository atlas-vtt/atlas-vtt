// @vitest-environment jsdom
import { TFile, type Plugin } from 'obsidian';
import { describe, expect, it, vi } from 'vitest';
import { AtlasWatch } from '../../src/atlas/atlas';
import { bookProvider } from '../../src/atlas/bookProvider';
import { t, type MessageKey } from '../../src/i18n';
import { Importer, type ImporterParts } from '../../src/plugin/Importer';
import { PdfPicker } from '../../src/plugin/pdfPicker';
import { registerEntryPoints } from '../../src/plugin/registerEntryPoints';
import { Notice } from '../mocks/obsidian';
import { atlasStandIn } from '../support/atlasApi';
import { unloadAfterTest } from '../support/unloadAfterTest';
import { BookLives } from '../../src/book/BookLives';

/** Atlas loaded without a plugin API, as Atlas VTT before its API was. */
const NO_API = Symbol('no API');

/**
 * The importer on an Obsidian whose Atlas hands out `api` (`undefined`: Atlas not installed or not enabled; `NO_API`:
 * Atlas without an API), its books' jobs made by `sessions`.
 */
function importerWith(api: unknown, sessions: unknown = undefined, library: unknown = undefined): Importer {
  const atlasPlugin = api === undefined ? {} : { 'atlas-vtt': api === NO_API ? {} : { api } };
  const app = { plugins: { plugins: atlasPlugin }, workspace: { on: () => ({}), offref: () => undefined, getLeavesOfType: () => [] } };
  const atlas = new AtlasWatch(app as never);
  atlas.start();
  const plugin = { app, manifest: { version: '1.0.0' } } as unknown as Plugin;
  return unloadAfterTest(new Importer(plugin, { atlas, sessions, library } as unknown as ImporterParts), atlas);
}

/** Atlases the importer cannot use, and what the importer says to do about each. */
const ATLAS_CASES: readonly (readonly [unknown, MessageKey])[] = [
  [undefined, 'atlas.missing'],
  [NO_API, 'atlas.older'],
  // A version that is no whole number of zero or more is none the importer can read: as an old Atlas's.
  ...[{ major: 0, minor: 2 }, '0.3', { major: Infinity, minor: 0 }, { major: 0, minor: Infinity }, { major: 0, minor: 3.5 }, { major: 0.5, minor: 0 }, { major: -1, minor: 9 }, { major: 0, minor: Number.NaN }]
    .map((apiVersion) => [{ ...atlasStandIn().api, apiVersion }, 'atlas.older'] as const),
  [{ ...atlasStandIn().api, apiVersion: { major: 2, minor: 0 } }, 'atlas.newer'],
  // One that lacks what the books show on and in: a later Atlas dropped it, one of the importer's own version never had it.
  [{ ...atlasStandIn().api, apiVersion: { major: 0, minor: 4 }, assetManager: undefined, views: undefined }, 'atlas.newer'],
  [{ ...atlasStandIn().api, assetManager: undefined, views: undefined }, 'atlas.older'],
];

describe('the books, which show on Atlas\'s Books tab', () => {
  it.each([[0, 3], [0, 4], [1, 0]])('open the asset manager on that tab, with Atlas of API %i.%i', (major, minor) => {
    const stand = atlasStandIn();
    const importer = importerWith({ ...stand.api, apiVersion: { major, minor } });
    // At its start the importer becomes Atlas's book provider (`BookSync`): without one, Atlas has no Books tab.
    stand.api.books.setProvider({ ...bookProvider(importer), collectionChanged: () => undefined });
    importer.openBooks();
    expect(stand.opened).toEqual(['books']);
  });

  it('open nothing without an Atlas the importer can use, and say what to do: install or enable Atlas, update Atlas, or update the importer', () => {
    for (const [api, text] of ATLAS_CASES) {
      Notice.shown = [];
      importerWith(api).openBooks();
      expect(Notice.shown).toEqual([t(text)]);
    }
  });

  it('are what the ribbon and the open command show', () => {
    const ribbon: Array<() => void> = [];
    const commands = new Map<string, () => void>();
    const plugin = {
      app: { workspace: { on: () => ({}), onLayoutReady: () => undefined } },
      registerView: vi.fn(), registerEvent: vi.fn(), register: vi.fn(), registerDomEvent: vi.fn(),
      // The resume pill's place in the status bar, which this test does not look at.
      addStatusBarItem: () => ({ addClass: vi.fn(), setAttribute: vi.fn(), toggleClass: vi.fn(), setText: vi.fn() }),
      addRibbonIcon: (_icon: string, _title: string, run: () => void) => ribbon.push(run),
      addCommand: (command: { id: string; callback: () => void }) => commands.set(command.id, command.callback),
    } as unknown as Plugin;
    const openBooks = vi.fn();
    registerEntryPoints(plugin, importerOf(openBooks));
    ribbon.forEach((run) => run());
    commands.get('open-start')?.();
    expect(openBooks).toHaveBeenCalledTimes(2);
  });
});

describe('a PDF opened where Atlas is not there or has another API', () => {
  it('is not looked at, from the command, the file menu, the computer or a book shown: a notice says what to do', async () => {
    const picked = vi.spyOn(PdfPicker.prototype, 'open').mockImplementation(() => undefined);
    for (const [api, text] of ATLAS_CASES) {
      Notice.shown = [];
      const probe = vi.fn(async () => null);
      const worked = vi.fn();
      const importer = importerWith(api, { lives: new BookLives(), probe, forVaultFile: () => null }, { worked });
      importer.pickPdf();
      await importer.openVaultPdf(Object.assign(new TFile(), { path: 'Books/Deep Dwellers.pdf', name: 'Deep Dwellers.pdf', extension: 'pdf' }));
      await importer.openFiles([new File(['%PDF'], 'Sky Lords.pdf', { type: 'application/pdf' })]);
      await importer.openAt('a'.repeat(64), 'page=3');
      await importer.showBook('a'.repeat(64));
      expect([picked.mock.calls.length, probe.mock.calls.length, worked.mock.calls.length, Notice.shown]).toEqual([0, 0, 0, Array(5).fill(t(text))]);
    }
    const probe = vi.fn(async () => null);
    const importer = importerWith(atlasStandIn().api, { lives: new BookLives(), probe, forVaultFile: () => null });
    importer.pickPdf();
    await importer.openFiles([new File(['%PDF'], 'Sky Lords.pdf', { type: 'application/pdf' })]);
    expect([picked.mock.calls.length, probe.mock.calls.length]).toEqual([1, 1]);
    picked.mockRestore();
  });
});

describe('tabs an older build left in the workspace', () => {
  it('are closed once the workspace is ready, the import tab with the book tabs', () => {
    const tabs = ['atlas-statblock-importer-start', 'atlas-statblock-importer-scan', 'atlas-statblock-importer'].map((type) => ({ type, detach: vi.fn() }));
    let ready = (): void => undefined;
    const plugin = {
      app: {
        workspace: {
          on: () => ({}),
          onLayoutReady: (run: () => void) => { ready = run; },
          getLeavesOfType: (type: string) => tabs.filter((tab) => tab.type === type),
        },
      },
      registerView: vi.fn(), registerEvent: vi.fn(), register: vi.fn(), registerDomEvent: vi.fn(), addRibbonIcon: vi.fn(), addCommand: vi.fn(),
      addStatusBarItem: () => ({ addClass: vi.fn(), setAttribute: vi.fn(), toggleClass: vi.fn(), setText: vi.fn() }),
    } as unknown as Plugin;
    registerEntryPoints(plugin, importerOf(vi.fn()));
    expect(tabs.some((tab) => tab.detach.mock.calls.length > 0)).toBe(false);
    ready();
    expect(tabs.map((tab) => tab.detach.mock.calls.length)).toEqual([1, 1, 1]);
  });
});

/** An importer as the entry points use it, with no jobs and no book shown. */
function importerOf(openBooks: () => void): Importer {
  const none = { subscribe: () => () => undefined, getSnapshot: () => [] };
  return { openBooks, jobs: none, sessions: none, bookOverlay: { subscribe: () => () => undefined }, openSessionIds: () => new Set() } as unknown as Importer;
}
