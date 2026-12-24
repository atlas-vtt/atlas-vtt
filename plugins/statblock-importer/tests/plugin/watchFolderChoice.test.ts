// @vitest-environment jsdom
import type { App, TFile } from 'obsidian';
import { describe, expect, it, vi } from 'vitest';
import { PdfPicker } from '../../src/plugin/pdfPicker';
import { vaultFile } from '../support/importerRig';
import '../support/obsidianDom';

const app = { vault: { getFiles: (): TFile[] => [vaultFile('Books/Book A.pdf')] }, workspace: { containerEl: document.body } } as unknown as App;

describe('the PDF picker over Atlas\'s Books tab', () => {
  it('offers to watch a folder beside the computer\'s PDFs where it is asked to, and asks for the folder when chosen', () => {
    const watch = vi.fn();
    const picker = new PdfPicker(app, vi.fn(), vi.fn(), watch);
    const items = picker.getItems();
    expect(items.map((item) => picker.getItemText(item))).toEqual(['From your computer…', 'Watch a folder…', 'Books/Book A.pdf']);
    picker.onChooseItem(items[1]!);
    expect(watch).toHaveBeenCalledTimes(1);
  });

  it('offers no folder where it is opened for a PDF alone', () => {
    const picker = new PdfPicker(app, vi.fn(), vi.fn());
    expect(picker.getItems().map((item) => picker.getItemText(item))).toEqual(['From your computer…', 'Books/Book A.pdf']);
  });
});

describe('the PDF picker\'s ways besides the vault\'s PDFs', () => {
  it('show their hints as secondary text, as Obsidian shows a row\'s note', () => {
    const picker = new PdfPicker(app, vi.fn(), vi.fn(), vi.fn());
    const hints = picker.getItems().slice(0, 2).map((item) => {
      const row = document.createElement('div');
      row.className = 'suggestion-item';
      picker.renderSuggestion({ item, match: { score: 0, matches: [] } }, row);
      return [row.querySelector('.suggestion-title')?.textContent, [...row.querySelectorAll('.suggestion-item.mod-complex .suggestion-note')].map((note) => note.textContent)];
    });
    expect(hints).toEqual([['From your computer…', ['A PDF outside this vault']], ['Watch a folder…', ['Every PDF put there is added']]]);
  });
});
