// @vitest-environment jsdom
import type { App } from 'obsidian';
import { afterEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import { draftOf } from '../../src/scanJob/book/bookDraft';
import type { SaveSummary } from '../../src/extract/extractionState';
import type { ImportUndo } from '../../src/scanJob/book/importUndo';
import { BookSaved } from '../../src/ui/scan/book/BookSaved';
import type { Atlas } from '../../src/atlas/atlas';
import { t } from '../../src/i18n';
import { atlasWith, bookPdf, fiveE, tokenLibrary } from '../scanJob/scanFixtures';
import { unloadAfterTest } from '../support/unloadAfterTest';
import { renderInBook, type BookHarness } from './bookViewHarness';

const DRAFT = draftOf(bookPdf('abc', 'Deep Dwellers.pdf', 9), [fiveE(1, 'Owlbear')], { templateId: null, createMode: 'with', folder: 'Deep Dwellers' });
const NOTHING: SaveSummary = { statblocks: 0, notes: [], pictures: 0, tokens: 0, folder: 'Deep Dwellers', library: null, leftOut: [], withoutArt: 0, patched: 0, conflicts: 0, keptPictures: 0 };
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
    // Ticked statblocks still wait: tokens alone were imported.
    expect(lines({ ...NOTHING, notYet: 12 })).toEqual(['Nothing was written', '12 ticked statblocks are not imported yet.']);
  });

  it('says of each note whether it was written, added to or left, and of every statblock left out why', () => {
    const summary: SaveSummary = { ...NOTHING, notes: [{ name: 'Owlbear', path: 'Owlbear.md', token: true, how: 'merged' }, { name: 'Ogre', path: 'Ogre.md', token: true, how: 'kept' }], leftOut: [{ name: null, page: 22, why: 'empty' }, { name: 'Pegasus', page: 4, why: 'skipped' }] };
    expect(lines(summary)[0]).toBe('1 note updated');
    const rows = [...(harness?.host.querySelectorAll('.asi-saved-notes li') ?? [])].map((row) => [...row.children].map((part) => part.textContent));
    expect(rows).toEqual([['Owlbear', t('book.saved.noteMerged')], ['Ogre', t('book.saved.noteKept')], ['Page 23', t('book.saved.empty')], ['Pegasus · Page 5', t('book.saved.skipped')]]);
    expect(lines({ ...summary, statblocks: 1 })[0]).toBe('2 statblocks imported');
    expect(lines({ ...summary, notes: summary.notes.slice(1) })[0]).toBe('Nothing was written');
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
    const summary = { ...NOTHING, statblocks: 2, notes: [{ name: 'Owlbear', path: 'Deep Dwellers/Owlbear.md', token: true }, { name: 'Ogre 2', path: 'Deep Dwellers/Ogre 2.md', token: false }] };
    const shown = renderInBook(React.createElement(BookSaved, { onUndo: () => undefined }), DRAFT, null, { summary }, 0, { app: { workspace: { openLinkText } } as unknown as App });
    unloadAfterTest(() => shown.unmount());
    const links = [...shown.host.querySelectorAll<HTMLAnchorElement>('.asi-saved-notes a')];
    expect(links.map((link) => link.textContent)).toEqual(['Owlbear', 'Ogre 2']);
    shown.click(links[1]);
    expect(openLinkText.mock.calls).toEqual([['Deep Dwellers/Ogre 2.md', '', 'tab']]);
  });

  it('says of each statblock whether it has a token, how one gets on a map, and how a statblock without one gets it', () => {
    const said = (tokens: readonly boolean[], atlas: Atlas | null): { rows: string[]; hints: string[] } => {
      const notes = tokens.map((token, at) => ({ name: `Owl ${at}`, path: `Owls/Owl ${at}.md`, token }));
      const shown = renderInBook(React.createElement(BookSaved, { onUndo: () => undefined }), DRAFT, atlas, { summary: { ...NOTHING, statblocks: notes.length, notes } });
      const rows = [...shown.host.querySelectorAll('.asi-saved-notes li')].map((row) => row.querySelector('.asi-muted')?.textContent ?? '');
      const hints = [t('book.saved.toMap'), t('book.saved.noToken'), t('book.saved.noAtlas')].filter((text) => shown.host.textContent?.includes(text));
      shown.unmount();
      return { rows, hints };
    };
    const atlas = atlasWith({ tokens: tokenLibrary() });
    expect(said([true, true], atlas)).toEqual({ rows: [t('book.saved.noteAndToken'), t('book.saved.noteAndToken')], hints: [t('book.saved.toMap')] });
    expect(said([true, false], atlas)).toEqual({ rows: [t('book.saved.noteAndToken'), t('book.saved.noteOnly')], hints: [t('book.saved.toMap'), t('book.saved.noToken')] });
    expect(said([false], null)).toEqual({ rows: [t('book.saved.noteOnly')], hints: [t('book.saved.noAtlas')] });
  });
});
