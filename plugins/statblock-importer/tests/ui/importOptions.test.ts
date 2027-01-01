// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import type { Atlas } from '../../src/atlas/atlas';
import { SaveDialog } from '../../src/ui/scan/book/SaveDialog';
import type { BookDraft } from '../../src/scanJob/book/bookDraft';
import { renderInBook, type BookHarness } from './bookViewHarness';
import { beastBook } from './ownScreenBook';

const NO_PARTS: Atlas = { sheet: null, tokens: null, systems: null, books: null, assetManager: null, views: null, playerView: null, libraryMaps: null, dice: null };

let view: BookHarness | null = null;
afterEach(() => view?.unmount());

function options(draft: BookDraft, atlas: Atlas | null = null): HTMLElement {
  vi.stubGlobal('activeDocument', document);
  view = renderInBook(React.createElement(SaveDialog, { open: true, tokensOnly: false, onClose: () => undefined }), draft, atlas, {}, 0, { app: { vault: { getAllFolders: () => [], getAllLoadedFiles: () => [], on: () => ({}), offref: () => undefined } } as unknown as App });
  return document.body;
}

describe('the options of an import', () => {
  it('of a book read by its own print name no template, and switch nothing', () => {
    const shown = options(beastBook().draft, NO_PARTS);
    expect(shown.textContent).toContain('Folder');
    expect(shown.textContent).not.toMatch(/template|picture of the page/i);
    expect(shown.querySelector('[role="switch"], .checkbox-container, input[type="checkbox"]')).toBeNull();
  });
});
