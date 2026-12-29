// @vitest-environment jsdom
import type { App } from 'obsidian';
import { afterEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import { draftOf } from '../../src/scanJob/book/bookDraft';
import type { SaveSummary } from '../../src/extract/extractionState';
import type { ImportUndo } from '../../src/scanJob/book/importUndo';
import { BookSaved } from '../../src/ui/scan/book/BookSaved';
import { bookPdf, fiveE } from '../scanJob/scanFixtures';
import { unloadAfterTest } from '../support/unloadAfterTest';
import { renderInBook, type BookHarness } from './bookViewHarness';

const DRAFT = draftOf(bookPdf('abc', 'Deep Dwellers.pdf', 9), [fiveE(1, 'Owlbear')], { templateId: null, createMode: 'with', folder: 'Deep Dwellers' });
const NOTHING: SaveSummary = { statblocks: 0, notes: [], pictures: 0, tokens: 0, folder: 'Deep Dwellers', library: null, patched: 0, conflicts: 0, keptPictures: 0 };
const IMPORTED: ImportUndo = { files: [], made: [], changed: new Map(), removed: [], before: { saved: [], library: [], savedContent: null } };

let harness: BookHarness | null = null;
afterEach(() => harness?.unmount());

function lines(summary: SaveSummary): string[] {
  harness?.unmount();
  harness = renderInBook(React.createElement(BookSaved, { onUndo: () => undefined }), DRAFT, null, { summary });
  return [...harness.host.querySelectorAll('h2, p')].map((line) => line.textContent ?? '');
}

describe('the saved screen', () => {
  it('names the tokens of an import of tokens alone, and no folder or statblock', () => {
    expect(lines({ ...NOTHING, library: { tokens: 1, collection: 'Monsters' } })).toEqual(['1 token imported', '1 token in Monsters']);
  });

  it('names the statblocks an import wrote and where, and says when an import changed nothing', () => {
    expect(lines({ ...NOTHING, statblocks: 2, library: { tokens: 1, collection: 'Monsters' } })).toEqual(['2 statblocks imported', 'In Deep Dwellers', '1 token in Monsters']);
    expect(lines(NOTHING)).toEqual(['Nothing changed since the last import']);
  });

  it('offers Undo import only where there is an import to undo', () => {
    const shown = renderInBook(React.createElement(BookSaved, { onUndo: () => undefined }), DRAFT, null, { summary: NOTHING, lastImport: null });
    unloadAfterTest(() => shown.unmount());
    const buttons = (): string[] => [...shown.host.querySelectorAll('button')].map((button) => button.textContent ?? '');
    expect(buttons()).not.toContain('Undo import');
    shown.set({ lastImport: IMPORTED });
    expect(buttons()).toContain('Undo import');
  });

  it('names each note it wrote and opens it in a tab of its own', () => {
    const openLinkText = vi.fn(async () => undefined);
    const summary = { ...NOTHING, statblocks: 2, notes: [{ name: 'Owlbear', path: 'Deep Dwellers/Owlbear.md' }, { name: 'Ogre 2', path: 'Deep Dwellers/Ogre 2.md' }] };
    const shown = renderInBook(React.createElement(BookSaved, { onUndo: () => undefined }), DRAFT, null, { summary }, 0, { app: { workspace: { openLinkText } } as unknown as App });
    unloadAfterTest(() => shown.unmount());
    const links = [...shown.host.querySelectorAll<HTMLAnchorElement>('.asi-saved-notes a')];
    expect(links.map((link) => link.textContent)).toEqual(['Owlbear', 'Ogre 2']);
    shown.click(links[1]);
    expect(openLinkText.mock.calls).toEqual([['Deep Dwellers/Ogre 2.md', '', 'tab']]);
  });
});
