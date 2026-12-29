// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import type { Atlas } from '../../src/atlas/atlas';
import { SaveDialog } from '../../src/ui/scan/book/SaveDialog';
import { book } from '../scanJob/bookSaveSupport';
import { renderInBook, type BookHarness } from './bookViewHarness';
import { beastBook } from './ownScreenBook';

const NO_PARTS: Atlas = { sheet: null, tokens: null, systems: null, books: null, assetManager: null, views: null, playerView: null, libraryMaps: null, dice: null };

let view: BookHarness | null = null;
afterEach(() => view?.unmount());

function options(draft: ReturnType<typeof book>, atlas: Atlas | null = null): HTMLElement {
  vi.stubGlobal('activeDocument', document);
  view = renderInBook(React.createElement(SaveDialog, { open: true, tokensOnly: false, onClose: () => undefined }), draft, atlas, {}, 0, { app: { vault: { getAllFolders: () => [], getAllLoadedFiles: () => [], on: () => ({}), offref: () => undefined } } as unknown as App });
  return document.body;
}

describe('the options of an import', () => {
  it('of a book read by its own print name no template, and turn the pictures of the page off and on', () => {
    const shown = options(beastBook().draft, { ...NO_PARTS, keepsPrints: true });
    expect(shown.textContent).not.toMatch(/template/i);
    const [toggle] = shown.querySelectorAll('[role="switch"], .checkbox-container, input[type="checkbox"]');
    view?.click(toggle);
    expect(view?.draft().noPrints).toBe(true);
    view?.click(shown.querySelector('[role="switch"], .checkbox-container, input[type="checkbox"]'));
    expect(view?.draft().noPrints).toBeUndefined();
  });

  it('keep the switch in its place, off and greyed out, where Atlas would send the picture to players, and say why', () => {
    const shown = options(beastBook().draft, NO_PARTS);
    const toggle = shown.querySelector<HTMLElement>('[role="switch"]');
    expect([toggle?.getAttribute('aria-checked'), toggle?.getAttribute('aria-disabled')]).toEqual(['false', 'true']);
    view?.click(toggle);
    expect(view?.draft().noPrints).toBeUndefined();
    React.act(() => toggle?.focus());
    expect(document.body.textContent).toContain('Update Atlas VTT first: this version would send the picture to players.');
    expect(document.body.textContent).not.toContain('Players never get it');
  });

  it('of a book a profile knows offer no picture of the page: its notes get none', () => {
    expect(options(book()).textContent).not.toContain('Picture of the page');
  });
});
