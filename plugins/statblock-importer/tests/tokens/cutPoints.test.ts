// @vitest-environment jsdom
import React from 'react';
import { Menu, type Plugin } from 'obsidian';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Atlas } from '../../src/atlas/atlas';
import { BookLives } from '../../src/book/BookLives';
import type { BookSessions } from '../../src/book/BookSessions';
import { t } from '../../src/i18n';
import { Importer, type ImporterParts } from '../../src/plugin/Importer';
import { draftOf } from '../../src/scanJob/book/bookDraft';
import { ImportButton } from '../../src/ui/scan/book/ImportButton';
import { SaveDialog } from '../../src/ui/scan/book/SaveDialog';
import { Notice } from '../mocks/obsidian';
import { atlasWith, bookPdf, tokenLibrary } from '../scanJob/scanFixtures';
import { atlasSource } from '../scanJob/scanJobFixtures';
import { sessionStandIn } from '../support/sessionStandIn';
import { unloadAfterTest } from '../support/unloadAfterTest';
import { renderInBook, type BookHarness } from '../ui/bookViewHarness';
import { vaultFile } from '../support/importerRig';

beforeAll(() => {
  vi.stubGlobal('window', globalThis);
});

let view: BookHarness | null = null;
afterEach(() => {
  view?.unmount();
  view = null;
  Reflect.set(Menu, 'shown', null);
  vi.restoreAllMocks();
});

const DRAFT = draftOf(bookPdf('abc', 'Deep Dwellers.pdf', 9), [], { templateId: null, createMode: 'new', folder: 'Deep Dwellers' });
const DRAWN = { ...DRAFT, tokens: [{ id: 't1', name: 'Token 1', crop: { page: 1, rect: [10, 10, 70, 70] as const } }] };

/** What the opened menu offers, by title. */
function menuTitles(harness: BookHarness): string[] {
  harness.click(harness.host.querySelector(`[aria-label="${t('book.import.more')}"]`));
  return ((Reflect.get(Menu, 'shown') as { items: { title: string }[] } | null)?.items ?? []).map((item) => item.title);
}

/** The labels of the import's options for a book that makes tokens alone, with Atlas's library or without. */
function optionLabels(atlas: Atlas | null): string[] {
  view = renderInBook(React.createElement(SaveDialog, { tokensOnly: true, open: true, onClose: () => undefined }), DRAWN, atlas);
  return [...document.body.querySelectorAll('.asi-book-save .asi-field-label')].map((label) => label.textContent ?? '');
}

/** Whether opening a PDF that forbids copying its text, or adding it to a collection (`added`), says so, in a build that extracts or not. */
async function lockedNotice(extracts: boolean, added = false): Promise<string[]> {
  Notice.shown = [];
  const job = sessionStandIn({ sha256: 'a'.repeat(64), sessionId: 'book-1', extractable: false, extracts, source: { kind: 'file', name: 'Locked.pdf' }, document: { pageSize: () => ({ width: 600, height: 800 }) } }, { extracted: false }).session;
  const sessions = { lives: new BookLives(), extracts, probe: async () => job, get: () => job } as unknown as BookSessions;
  const plugin = { app: { workspace: { getLeavesOfType: () => [] } }, manifest: { version: '1.0.0' } } as unknown as Plugin;
  const importer = unloadAfterTest(new Importer(plugin, { sessions, library: { worked: () => undefined, heldOutside: () => undefined, load: async () => undefined, getSnapshot: () => ({ books: [] }), choose: async () => undefined }, covers: { settled: async () => undefined }, atlas: atlasSource(atlasWith({ views: { overlayHost: async () => null } })) } as unknown as ImporterParts));
  vi.spyOn(importer, 'showBook').mockResolvedValue(undefined);
  const file = new File(['%PDF'], 'Locked.pdf', { type: 'application/pdf' });
  await (added ? importer.addBook(vaultFile('Books/Locked.pdf'), 'c1') : importer.openFiles([file]));
  return Notice.shown;
}

describe('a book that makes tokens alone', () => {
  it('imports from a menu of no scopes: the import\'s options alone', () => {
    view = renderInBook(React.createElement(ImportButton, { tokensOnly: true, onOptions: () => undefined, onUndo: () => undefined }), DRAWN, atlasWith({ tokens: tokenLibrary() }));
    expect(menuTitles(view)).toEqual([t('book.import.options')]);
  });

  it('asks for the folder of its tokens\' pictures only without Atlas\'s library, under that name', () => {
    expect(optionLabels(atlasWith({ tokens: tokenLibrary() }))).toEqual([t('book.saveDialog.collection')]);
    view?.unmount();
    expect(optionLabels(null)).toEqual([t('tokens.folder')]);
  });

  it('says nothing of a PDF that forbids copying its text, of which a build that extracts says it finds no statblocks', async () => {
    expect(await lockedNotice(true)).toEqual([t('reader.noExtraction.notice', { file: 'Locked.pdf' })]);
    expect(await lockedNotice(false)).toEqual([]);
  });

  it('says nothing of such a PDF added to a collection, of which a build that extracts says it', async () => {
    expect(await lockedNotice(true, true)).toEqual([t('reader.noExtraction.notice', { file: 'Locked.pdf' })]);
    expect(await lockedNotice(false, true)).toEqual([]);
  });
});
