// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { draftOf, type BookDraft } from '../../src/scanJob/book/bookDraft';
import type { ImportUndo } from '../../src/scanJob/book/importUndo';
import { UndoDialog } from '../../src/ui/scan/UndoDialog';
import { bookPdf, fiveE } from '../scanJob/scanFixtures';
import { renderInBook, type BookHarness } from './bookViewHarness';

const GOBLIN = 'Deep Dwellers/Goblin.md';

function book(): BookDraft {
  const draft = draftOf(bookPdf('abc', 'Deep Dwellers.pdf', 9), [fiveE(1, 'Aboleth'), fiveE(2, 'Goblin')], { templateId: 'builtin:5e-2024-monster', createMode: 'with', folder: 'Deep Dwellers' });
  return { ...draft, saved: [{ of: { kind: 'note', id: 'statblock-2' }, path: GOBLIN, written: 'w', made: 'm' }] };
}

/** An Import that only wrote Goblin's note over again. */
const CHANGED_GOBLIN: ImportUndo = { files: [{ path: GOBLIN, before: { text: 'before' }, binary: false, after: 'w' }], made: [], changed: new Map(), removed: [], stamps: new Map(), before: { saved: [], library: [], imported: {} } };

let view: BookHarness | null = null;
afterEach(() => view?.unmount());

describe('the dialog of Undo import', () => {
  it('asks in two words, under an icon as Atlas\'s dialogs do, and names no file', () => {
    view = renderInBook(React.createElement(UndoDialog, { open: true, onClose: () => undefined }), book(), null, { lastImport: CHANGED_GOBLIN });
    const title = view.host.ownerDocument.querySelector('.asi-dialog__title');
    expect([title?.textContent, title?.querySelector('.asi-dialog__icon svg') !== null]).toEqual(['Undo import?', true]);
  });

  it('says only what the Import did: no notes removed where it removed none', () => {
    view = renderInBook(React.createElement(UndoDialog, { open: true, onClose: () => undefined }), book(), null, { lastImport: CHANGED_GOBLIN });
    const lines = [...view.host.ownerDocument.querySelectorAll('.asi-dialog__message:not(.asi-muted)')].map((line) => line.textContent);
    expect(lines).toEqual(['1 file the import changed is put back as it was.']);
  });

  it('adds in a few words where removed files go and what stays, and says nothing of the book, which is open', () => {
    const hints = [false, true].map((tokensOnly) => {
      view?.unmount();
      view = renderInBook(React.createElement(UndoDialog, { open: true, onClose: () => undefined, tokensOnly }), book(), null, { lastImport: CHANGED_GOBLIN });
      return view.host.ownerDocument.querySelector('.asi-dialog__message.asi-muted')?.textContent ?? '';
    });
    expect(hints.map((hint) => [hint.includes('trash'), hint.split(' ').length <= 16, /book/i.test(hint)])).toEqual([[true, true, false], [true, true, false]]);
  });

  it('says how many tokens an Import only changed stay as they are', () => {
    const changedToken: ImportUndo = { ...CHANGED_GOBLIN, files: [], changed: new Map([['token-1', { name: 'Goblin' }], ['token-2', { name: 'Aboleth' }]]) };
    view = renderInBook(React.createElement(UndoDialog, { open: true, onClose: () => undefined }), book(), null, { lastImport: changedToken });
    const lines = [...view.host.ownerDocument.querySelectorAll('.asi-dialog__message:not(.asi-muted)')].map((line) => line.textContent);
    expect(lines).toEqual(['2 tokens the import changed stay as they are in Atlas\'s library.']);
  });
});
