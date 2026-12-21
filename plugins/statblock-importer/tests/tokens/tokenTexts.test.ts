// @vitest-environment jsdom
import { TFile, type Plugin } from 'obsidian';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import { AtlasWatch } from '../../src/atlas/atlas';
import { bookProvider, type ProviderImporter } from '../../src/atlas/bookProvider';
import { t } from '../../src/i18n';
import { en } from '../../src/i18n/locales/en';
import type { LibraryBook } from '../../src/library/libraryModel';
import { Importer, type ImporterParts } from '../../src/plugin/Importer';
import { registerEntryPoints } from '../../src/plugin/registerEntryPoints';
import { ScanKeys } from '../../src/ui/read/scanKeys';
import { Menu, Notice } from '../mocks/obsidian';
import { atlasStandIn } from '../support/atlasApi';
import { unloadAfterTest } from '../support/unloadAfterTest';
import '../support/obsidianDom';
import { EXTRACTION_WORDS } from './tokensPanel';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

/** The sessions of an importer of a build that extracts no statblocks, holding no book. */
const TOKEN_SESSIONS = { extracts: false, subscribe: () => () => undefined, getSnapshot: () => [] };

/** What the importer's ways in are named, in Obsidian's ribbon, palette and a PDF's file menu, and whether it put anything in the status bar. */
function waysIn(): { readonly names: string[]; readonly statusBar: number } {
  const names: string[] = [];
  let fileMenu: ((menu: Menu, file: TFile) => void) | null = null;
  const statusBar = vi.fn(() => ({ addClass: vi.fn(), setAttribute: vi.fn(), toggleClass: vi.fn(), setText: vi.fn() }));
  const plugin = {
    app: {
      workspace: {
        on: (name: string, run: (menu: Menu, file: TFile) => void) => {
          if (name === 'file-menu') fileMenu = run;
          return {};
        },
        onLayoutReady: () => undefined,
      },
    },
    registerEvent: vi.fn(), register: vi.fn(), registerDomEvent: vi.fn(), addStatusBarItem: statusBar,
    addRibbonIcon: (_icon: string, title: string) => names.push(title),
    addCommand: (command: { name: string }) => names.push(command.name),
  } as unknown as Plugin;
  registerEntryPoints(plugin, { sessions: TOKEN_SESSIONS, library: { getSnapshot: () => ({ books: [] }) }, bookOverlay: { subscribe: () => () => undefined } } as unknown as Importer);
  const menu = new Menu();
  (fileMenu as ((menu: Menu, file: TFile) => void) | null)?.(menu, Object.assign(new TFile(), { path: 'Books/B.pdf', name: 'B.pdf', extension: 'pdf' }));
  return { names: [...names, ...menu.items.map((item) => item.title)], statusBar: statusBar.mock.calls.length };
}

/** What the importer says where Atlas is missing, too old or too new for it. */
function atlasNotices(): string[] {
  const apis = [undefined, {}, { api: { ...atlasStandIn().api, apiVersion: { major: 9, minor: 0 } } }];
  return apis.flatMap((api) => {
    Notice.shown = [];
    const app = { plugins: { plugins: api === undefined ? {} : { 'atlas-vtt': api } }, workspace: { on: () => ({}), offref: () => undefined, getLeavesOfType: () => [] } };
    const atlas = new AtlasWatch(app as never);
    atlas.start();
    const importer = unloadAfterTest(new Importer({ app, manifest: { version: '1.0.0' } } as unknown as Plugin, { atlas, sessions: TOKEN_SESSIONS } as unknown as ImporterParts), atlas);
    importer.openBooks();
    return Notice.shown;
  });
}

/** What Atlas's Books tab shows of a read book: its line and its menu. */
function card(): string[] {
  const book = { sha256: 'a'.repeat(64), title: 'Deep Dwellers', stage: { kind: 'read', found: 4 }, pdf: { kind: 'vault', path: 'Books/Deep Dwellers.pdf' } } as unknown as LibraryBook;
  const provider = bookProvider({ sessions: TOKEN_SESSIONS, library: { getSnapshot: () => ({ books: [book] }), subscribe: () => () => undefined }, bookOverlay: { canOpenView: () => false } } as unknown as ProviderImporter);
  return [provider.status(book.sha256)?.line ?? '', ...provider.menu(book.sha256).map((item) => item.title)];
}

describe('the texts of a build that extracts no statblocks, outside a book\'s panel', () => {
  it('name its ways in, say what Atlas lacks, and give a book no line nor Read again, all without extraction', () => {
    const ways = waysIn();
    const said = [...ways.names, ...atlasNotices(), ...card()];
    expect([ways.names.length, ways.statusBar, card()]).toEqual([4, 0, ['', t('library.menu.reveal')]]);
    expect(said.filter((text) => EXTRACTION_WORDS.test(text))).toEqual([]);
  });

  it('are its own, each true of a plugin that reads books and makes tokens', () => {
    const own = Object.entries(en).filter(([key]) => key.startsWith('tokens.')).flatMap(([, message]) => (typeof message === 'string' ? [message] : Object.values(message)));
    expect(own.filter((text) => EXTRACTION_WORDS.test(text))).toEqual([]);
  });
});
