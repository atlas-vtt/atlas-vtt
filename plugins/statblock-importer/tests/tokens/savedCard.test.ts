// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import type { SaveSummary } from '../../src/extract/extractionState';
import { t } from '../../src/i18n';
import { draftOf } from '../../src/scanJob/book/bookDraft';
import { TokensSaved } from '../../src/ui/tokens/TokensSaved';
import { bookPdf } from '../scanJob/scanFixtures';
import { renderInBook, type BookHarness } from '../ui/bookViewHarness';

const DRAFT = draftOf(bookPdf('abc', 'Deep Dwellers.pdf', 9), [], { templateId: null, createMode: 'new', folder: 'Deep Dwellers' });
const NOTHING: SaveSummary = { statblocks: 0, notes: [], pictures: 0, tokens: 0, folder: 'Deep Dwellers', library: null, leftOut: [], withoutArt: 0, patched: 0, conflicts: 0, keptPictures: 0 };

let view: BookHarness | null = null;
afterEach(() => view?.unmount());

function lines(library: SaveSummary['library']): string[] {
  view?.unmount();
  view = renderInBook(React.createElement(TokensSaved, { tokensOnly: true, onUndo: () => undefined }), DRAFT, null, { summary: { ...NOTHING, library } });
  return [...view.host.querySelectorAll('h2, p')].map((line) => line.textContent ?? '');
}

describe('what the token panel says an import of tokens made', () => {
  it('counts as imported only the tokens it made, says by collection where they went, and how many it changed where they lie', () => {
    expect(lines({ tokens: 3, collection: 'Deep dwellers', updated: 1, elsewhere: [{ collection: 'Monsters', tokens: 1 }] })).toEqual([
      t('book.saved.tokensTitle', { count: 2 }), t('book.saved.collection', { count: 1, collection: 'Deep dwellers' }), t('book.saved.collection', { count: 1, collection: 'Monsters' }), t('book.saved.updated', { count: 1 }),
    ]);
  });

  it('says that it changed tokens, and imported none, where it made none', () => {
    expect(lines({ tokens: 2, collection: null, updated: 2 })).toEqual([t('book.saved.updatedTitle', { count: 2 }), t('book.saved.updated', { count: 2 })]);
  });

  it('says how many tokens were unchanged when an import skipped them, and omits the line when nothing changed at all', () => {
    view?.unmount();
    view = renderInBook(React.createElement(TokensSaved, { tokensOnly: true, onUndo: () => undefined }), DRAFT, null, {
      summary: { ...NOTHING, library: { tokens: 12, collection: 'Monsters' }, unchanged: 53 },
    });
    expect([...view.host.querySelectorAll('h2, p')].map((line) => line.textContent ?? '')).toEqual([
      t('book.saved.tokensTitle', { count: 12 }),
      t('book.saved.collection', { count: 12, collection: 'Monsters' }),
      t('book.saved.unchanged', { count: 53 }),
    ]);
    view.unmount();
    view = renderInBook(React.createElement(TokensSaved, { tokensOnly: true, onUndo: () => undefined }), DRAFT, null, {
      summary: { ...NOTHING, unchanged: 65 },
    });
    expect([...view.host.querySelectorAll('h2, p')].map((line) => line.textContent ?? '')).toEqual([t('book.saved.nothing')]);
  });
});
