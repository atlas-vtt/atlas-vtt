// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import { SaveDialog } from '../../src/ui/scan/book/SaveDialog';
import { book } from '../scanJob/bookSaveSupport';
import { renderInBook, type BookHarness } from './bookViewHarness';
import { beastBook } from './ownScreenBook';

let view: BookHarness | null = null;
afterEach(() => view?.unmount());

function options(draft: ReturnType<typeof book>): HTMLElement {
  vi.stubGlobal('activeDocument', document);
  view = renderInBook(React.createElement(SaveDialog, { open: true, tokensOnly: false, onClose: () => undefined }), draft, null, {}, 0, { app: { vault: { getAllFolders: () => [], getAllLoadedFiles: () => [], on: () => ({}), offref: () => undefined } } as unknown as App });
  return document.body;
}

describe('the options of an import', () => {
  it('of a book read by its own print name no template, and turn the pictures of the page off and on', () => {
    const shown = options(beastBook().draft);
    expect(shown.textContent).not.toMatch(/template/i);
    const [toggle] = shown.querySelectorAll('[role="switch"], .checkbox-container, input[type="checkbox"]');
    view?.click(toggle);
    expect(view?.draft().noPrints).toBe(true);
    view?.click(shown.querySelector('[role="switch"], .checkbox-container, input[type="checkbox"]'));
    expect(view?.draft().noPrints).toBeUndefined();
  });

  it('of a book a profile knows offer no picture of the page: its notes get none', () => {
    expect(options(book()).textContent).not.toContain('Picture of the page');
  });
});
