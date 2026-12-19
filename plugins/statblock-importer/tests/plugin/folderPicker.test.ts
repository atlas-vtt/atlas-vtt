// @vitest-environment jsdom
import type { App } from 'obsidian';
import { describe, expect, it, vi } from 'vitest';
import { FolderPicker } from '../../src/plugin/folderPicker';
import { TFile, TFolder } from '../mocks/obsidian';

const folders = ['', 'Books', 'Books/Old', 'Shelf', 'Shelf/Cairn', 'atlas-vtt', 'atlas-vtt/campaigns/a/explored', 'atlas-vtt-notes'];
const app = { vault: { getAllLoadedFiles: () => [...folders.map((path) => new TFolder(path)), new TFile('Shelf/A.pdf')] } } as unknown as App;

describe('the picker of a folder to watch', () => {
  it('offers the vault\'s folders but Atlas\'s own and what lies in it, a folder watched already and what lies in it', () => {
    const picker = new FolderPicker(app, ['Books'], vi.fn());
    expect(picker.getItems().map((folder) => picker.getItemText(folder))).toEqual(['atlas-vtt-notes', 'Shelf', 'Shelf/Cairn']);
  });
});
