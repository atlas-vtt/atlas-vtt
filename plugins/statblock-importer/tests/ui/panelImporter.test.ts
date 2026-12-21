// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { windowHandle } from '../../src/panels/windowHandle';
import { panelImporter, type PanelParts } from '../../src/ui/panel/panelImporter';

function importer(): PanelParts & Record<'openBooks' | 'pickPdf' | 'findPdf', ReturnType<typeof vi.fn>> {
  return { app: {}, settings: {}, library: {}, sessions: {}, openBook: vi.fn(), pickPdf: vi.fn(), findPdf: vi.fn(), openBooks: vi.fn() } as never;
}

describe('a book\'s ways out of Atlas\'s overlay', () => {
  it('closes the book before the books show on Atlas\'s Books tab', () => {
    const parts = importer();
    const order: string[] = [];
    parts.openBooks.mockImplementation(() => order.push('books'));
    panelImporter(parts, { close: () => order.push('close'), stash: () => undefined, setMode: () => undefined, setShape: () => undefined, onClosing: () => () => undefined, hold: () => () => undefined, widen: () => false, canWiden: () => false }).showLibrary();
    expect(order).toEqual(['close', 'books']);
  });

  it('shows the book over the whole view through Atlas\'s panel, which stays open', () => {
    const modes: string[] = [];
    const close = vi.fn();
    panelImporter(importer(), { close, stash: () => undefined, setMode: (mode) => modes.push(mode), setShape: () => undefined, onClosing: () => () => undefined, hold: () => () => undefined, widen: () => false, canWiden: () => false }).showFull();
    expect([modes, close.mock.calls.length]).toEqual([['full'], 0]);
  });

  it('opens the PDF picker, and asks for a missing book\'s PDF, with the overlay left open', () => {
    const parts = importer();
    const close = vi.fn();
    const ways = panelImporter(parts, { close, stash: () => undefined, setMode: () => undefined, setShape: () => undefined, onClosing: () => () => undefined, hold: () => () => undefined, widen: () => false, canWiden: () => false });
    ways.pickPdf();
    ways.findPdf({ sha256: 'b'.repeat(64), title: 'Deep Dwellers' });
    expect([parts.pickPdf.mock.calls.length, parts.findPdf.mock.calls[0]?.[0], close.mock.calls.length]).toEqual([1, { sha256: 'b'.repeat(64), title: 'Deep Dwellers' }, 0]);
  });

  it('stashes the view through its panel as the stash button does, and in a window of its own, which has no stash, does nothing', () => {
    const calls: string[] = [];
    const overlay = { close: () => calls.push('close'), stash: () => calls.push('stash'), setMode: () => undefined, setShape: () => undefined, onClosing: () => () => undefined, hold: () => () => undefined, widen: () => false, canWiden: () => false };
    panelImporter(importer(), overlay).stash();
    const inWindow = windowHandle(document.createElement('div'), () => calls.push('window closed'), () => calls.push('window shown'), () => undefined);
    panelImporter(importer(), inWindow.handle).stash();
    expect(calls).toEqual(['stash']);
  });
});
